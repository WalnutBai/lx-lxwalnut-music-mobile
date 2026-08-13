import { useCallback, useRef, useState } from 'react'
import { useI18n } from '@/lang'
import { toast } from '@/utils/tools'
import { sourceTestLog } from '@/utils/log'
import { parseIntervalMs, parseTimeoutMs, sources } from '@/utils/sourceTest/constants'
import type { SourceId } from '@/utils/sourceTest/constants'
import { testSource } from '@/utils/sourceTest'
import type { SourceKeywords, TestMode, TestResult, TestSpeed } from '@/utils/sourceTest/types'

interface UseTestRunnerParams {
  keywords: SourceKeywords
  intervalSeconds: string
  qualityIntervalSeconds: string
  testTimeoutSeconds: string
  qualityTimeoutSeconds: string
  testMode: TestMode
  testSpeed: TestSpeed
}

/**
 * 测试调度层：全量/单源测试编排、超时控制、平台间隔、统一终止、进度上报与计时
 */
export const useTestRunner = ({
  keywords,
  qualityIntervalSeconds,
  testTimeoutSeconds,
  qualityTimeoutSeconds,
  testMode,
  testSpeed,
}: UseTestRunnerParams) => {
  const t = useI18n()
  const [results, setResults] = useState<TestResult[]>([])
  const [isTesting, setIsTesting] = useState(false)
  const [testingSourceId, setTestingSourceId] = useState<string | null>(null)
  const [elapsedTime, setElapsedTime] = useState(0)

  const shouldContinueTesting = useRef(true)
  const testStartTimeRef = useRef<number>(0)
  const elapsedTimerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  // 所有正在进行的测试请求统一注册，终止按钮可一次性全部中止
  const abortControllersRef = useRef<Map<string, AbortController>>(new Map())

  const stopElapsedTimer = useCallback(() => {
    if (elapsedTimerRef.current) {
      clearInterval(elapsedTimerRef.current)
      elapsedTimerRef.current = null
    }
  }, [])

  const handleStop = useCallback(() => {
    shouldContinueTesting.current = false
    setIsTesting(false)
    stopElapsedTimer()
    abortControllersRef.current.forEach(controller => controller.abort())
    abortControllersRef.current.clear()
    sourceTestLog.event('========== 用户请求停止测试 ==========', '========== 用户请求停止测试 ==========')
  }, [stopElapsedTimer])

  /** 单源测试执行：超时保护 + 竞速 + 结果落盘（含超时态） */
  const runSingleSource = useCallback(async (source: { id: SourceId; name: string }, keyword: string) => {
    const timeoutMs = parseTimeoutMs(testTimeoutSeconds, 20)
    const qualityIntervalMs = parseIntervalMs(qualityIntervalSeconds)
    const qualityTimeoutMs = parseTimeoutMs(qualityTimeoutSeconds, 5)
    const abortController = new AbortController()
    abortControllersRef.current.set(source.id, abortController)
    let isTimeout = false

    const timeoutPromise = new Promise<{ success: false }>((resolve) => {
      setTimeout(() => {
        isTimeout = true
        abortController.abort()
        resolve({ success: false })
      }, timeoutMs)
    })

    const testPromise = testSource({
      source,
      keyword,
      qualityIntervalMs,
      qualityTimeoutMs,
      abortController,
      onProgress: (msg) => {
        setResults(prev => prev.map(r =>
          r.source === source.id ? { ...r, progress: msg } : r
        ))
      },
      testMode,
    })

    const result = await Promise.race([testPromise, timeoutPromise])

    if (!('success' in result) || isTimeout) {
      sourceTestLog.event(`[${source.name}] 测试超时已跳过`, `[${source.id === 'tx' ? 'QQ' : source.id.toUpperCase()}] 测试超时已跳过`)
      setResults(prev => prev.map(r =>
        r.source === source.id ? {
          ...r,
          status: 'failed',
          delay: null,
          maxQuality: null,
          message: t('setting_basic_source_test_timeout_skipped', { seconds: timeoutMs / 1000 }),
          searchedSong: '',
          progress: undefined,
        } : r
      ))
    } else {
      setResults(prev => prev.map(r =>
        r.source === source.id ? {
          ...r,
          status: result.success ? 'success' : 'failed',
          delay: result.delay,
          maxQuality: testMode === 'full' ? result.maxQuality : (result.success ? result.maxQuality : null),
          message: result.message,
          searchedSong: result.searchedSong,
          warnings: result.warnings,
          encryptedWarnings: result.encryptedWarnings,
          pluginBugIssues: result.pluginBugIssues,
          typeDowngradeWarnings: result.typeDowngradeWarnings,
          permissionWarnings: result.permissionWarnings,
          fullResults: result.fullResults,
          fullStats: result.fullStats,
          progress: undefined,
        } : r
      ))
    }

    abortControllersRef.current.delete(source.id)
    setTestingSourceId(null)
  }, [testMode, testTimeoutSeconds, qualityIntervalSeconds, qualityTimeoutSeconds, t])

  /** 全部测试：串行模式按平台顺序逐个测试；并行模式五个平台同时启动；每个平台内部继续按既有音质顺序执行，支持统一终止 */
  const handleTest = useCallback(async () => {
    shouldContinueTesting.current = true
    setIsTesting(true)
    setElapsedTime(0)
    testStartTimeRef.current = Date.now()

    elapsedTimerRef.current = setInterval(() => {
      const elapsed = Math.floor((Date.now() - testStartTimeRef.current) / 1000)
      setElapsedTime(elapsed)
    }, 1000)

    const runTest = async () => {
      setResults(sources.map(source => ({
        source: source.id,
        name: source.name,
        delay: null,
        maxQuality: null,
        status: 'pending',
        message: '',
        searchedSong: '',
        warnings: undefined,
        encryptedWarnings: undefined,
        pluginBugIssues: undefined,
      })))

      sourceTestLog.event('========== 开始源测试 ==========', '========== 开始源测试 ==========')
      sources.forEach(s => {
        sourceTestLog.event(
          `[${s.name}] 关键词: "${keywords[s.id as keyof SourceKeywords]}"`,
          `[${s.id === 'tx' ? 'QQ' : s.id.toUpperCase()}] 关键词: "${keywords[s.id as keyof SourceKeywords]}"`
        )
      })

      const sourceTasks = testSpeed === 'serial'
        ? (async () => {
          for (let i = 0; i < sources.length; i++) {
            if (!shouldContinueTesting.current) return

            const source = sources[i]
            const keyword = keywords[source.id as keyof SourceKeywords]

            if (!keyword.trim()) {
              setResults(prev => prev.map(r =>
                r.source === source.id ? {
                  ...r,
                  status: 'failed',
                  message: t('setting_basic_source_test_empty_keyword'),
                } : r
              ))
              continue
            }

            setResults(prev => prev.map(r =>
              r.source === source.id ? {
                ...r,
                status: 'testing',
                message: '',
                searchedSong: '',
                warnings: undefined,
                encryptedWarnings: undefined,
                pluginBugIssues: undefined,
                typeDowngradeWarnings: undefined,
                permissionWarnings: undefined,
                maxQuality: null,
                progress: t('setting_basic_source_test_progress', { name: source.name }),
              } : r
            ))

            await runSingleSource(source, keyword)
          }
        })()
        : (async () => {
          const tasks = sources.map(async (source) => {
            if (!shouldContinueTesting.current) return

            const keyword = keywords[source.id as keyof SourceKeywords]

            if (!keyword.trim()) {
              setResults(prev => prev.map(r =>
                r.source === source.id ? {
                  ...r,
                  status: 'failed',
                  message: t('setting_basic_source_test_empty_keyword'),
                } : r
              ))
              return
            }

            setResults(prev => prev.map(r =>
              r.source === source.id ? {
                ...r,
                status: 'testing',
                message: '',
                searchedSong: '',
                warnings: undefined,
                encryptedWarnings: undefined,
                pluginBugIssues: undefined,
                typeDowngradeWarnings: undefined,
                permissionWarnings: undefined,
                maxQuality: null,
                progress: t('setting_basic_source_test_progress', { name: source.name }),
              } : r
            ))

            await runSingleSource(source, keyword)
          })
          await Promise.allSettled(tasks)
        })()

      await sourceTasks

      if (!shouldContinueTesting.current) {
        sourceTestLog.event('========== 测试被用户停止 ==========', '========== 测试被用户停止 ==========')
      } else {
        sourceTestLog.event('========== 源测试完成 ==========', '========== 源测试完成 ==========')
      }
      stopElapsedTimer()
      setIsTesting(false)
      setTestingSourceId(null)
    }

    await runTest()
  }, [keywords, runSingleSource, stopElapsedTimer, testSpeed, t])

  /** 单源测试：只测指定平台，其余平台结果保持不变（不清空、不重置为待测） */
  const handleTestSingleSource = useCallback(async (source: { id: SourceId; name: string }) => {
    const keyword = keywords[source.id as keyof SourceKeywords]
    if (!keyword.trim()) {
      toast(t('setting_basic_source_test_enter_keyword', { name: source.name }))
      return
    }

    setResults(prev => {
      if (prev.length === 0) {
        return sources.map(s => ({
          source: s.id,
          name: s.name,
          delay: null,
          maxQuality: null,
          status: s.id === source.id ? 'testing' : 'pending',
          message: '',
          searchedSong: '',
          warnings: undefined,
          encryptedWarnings: undefined,
          pluginBugIssues: undefined,
        }))
      }
      return prev.map(r => {
        if (r.source === source.id) {
          return {
            ...r,
            status: 'testing',
            message: '',
            searchedSong: '',
            maxQuality: null,
            warnings: undefined,
            encryptedWarnings: undefined,
            pluginBugIssues: undefined,
            typeDowngradeWarnings: undefined,
            permissionWarnings: undefined,
            progress: t('setting_basic_source_test_progress', { name: source.name }),
          }
        }
        return r
      })
    })

    setTestingSourceId(source.id)
    await runSingleSource(source, keyword)
    stopElapsedTimer()
  }, [keywords, runSingleSource, stopElapsedTimer, t])

  return {
    results,
    setResults,
    isTesting,
    testingSourceId,
    elapsedTime,
    handleTest,
    handleTestSingleSource,
    handleStop,
  }
}
