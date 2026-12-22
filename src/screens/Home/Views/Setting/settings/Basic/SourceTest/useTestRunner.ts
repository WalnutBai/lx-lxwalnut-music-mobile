import { useCallback, useRef, useState } from 'react'
import { useI18n } from '@/lang'
import { toast } from '@/utils/tools'
import { getSourceTestLogMark, readSourceTestLogSince, sourceTestLog } from '@/utils/log'
import { parseIntervalMs, parseTimeoutMs, sources } from '@/utils/sourceTest/constants'
import type { SourceId } from '@/utils/sourceTest/constants'
import { testSource } from '@/utils/sourceTest'
import { appendSourceTestHistory } from '@/utils/sourceTest/history'
import type { HistoryKind } from '@/utils/sourceTest/history'
import type {
  SearchMode,
  SourceKeywords,
  SingleSourceTestResult,
  TestMode,
  TestResult,
  TestRule,
  TestSpeed,
} from '@/utils/sourceTest/types'

interface UseTestRunnerParams {
  keywords: SourceKeywords
  intervalSeconds: string
  qualityIntervalSeconds: string
  testTimeoutSeconds: string
  qualityTimeoutSeconds: string
  testMode: TestMode
  testSpeed: TestSpeed
  searchMode: SearchMode
  testRule: TestRule
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

const PARTIAL_RESULT_WAIT_MS = 5000

const emptyResult = (source: { id: string; name: string }): TestResult => ({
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
})

export const useTestRunner = ({
  keywords,
  intervalSeconds,
  qualityIntervalSeconds,
  testTimeoutSeconds,
  qualityTimeoutSeconds,
  testMode,
  testSpeed,
  searchMode,
  testRule,
}: UseTestRunnerParams) => {
  const t = useI18n()
  const [results, setResults] = useState<TestResult[]>([])
  const [isTesting, setIsTesting] = useState(false)
  const [testingSourceId, setTestingSourceId] = useState<string | null>(null)
  const [elapsedTime, setElapsedTime] = useState(0)

  const resultsRef = useRef<TestResult[]>([])
  const shouldContinueTesting = useRef(true)
  const testStartTimeRef = useRef<number>(0)
  const elapsedTimerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const abortControllersRef = useRef<Map<string, AbortController>>(new Map())

  const commitResults = useCallback((updater: (prev: TestResult[]) => TestResult[]) => {
    const next = updater(resultsRef.current)
    resultsRef.current = next
    setResults(next)
  }, [])

  const setResultsValue = useCallback((next: TestResult[]) => {
    resultsRef.current = next
    setResults(next)
  }, [])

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
    abortControllersRef.current.forEach((controller) => controller.abort())
    abortControllersRef.current.clear()
    sourceTestLog.event(
      '========== 用户请求停止测试 ==========',
      '========== 用户请求停止测试 =========='
    )
  }, [stopElapsedTimer])

  const applyResult = useCallback(
    (sourceId: string, result: SingleSourceTestResult) => {
      commitResults((prev) =>
        prev.map((r) =>
          r.source === sourceId
            ? {
                ...r,
                status: result.success ? 'success' : 'failed',
                delay: result.delay,
                maxQuality:
                  testMode === 'full'
                    ? result.maxQuality
                    : result.success
                      ? result.maxQuality
                      : null,
                message: result.message,
                searchedSong: result.searchedSong,
                searchNote: result.searchNote,
                warnings: result.warnings,
                encryptedWarnings: result.encryptedWarnings,
                pluginBugIssues: result.pluginBugIssues,
                typeDowngradeWarnings: result.typeDowngradeWarnings,
                permissionWarnings: result.permissionWarnings,
                fullResults: result.fullResults,
                fullStats: result.fullStats,
                progress: undefined,
              }
            : r
        )
      )
    },
    [commitResults, testMode]
  )

  const runSingleSource = useCallback(
    async (source: { id: SourceId; name: string }, keyword: string) => {
      const timeoutMs = parseTimeoutMs(testTimeoutSeconds, 20)
      const qualityIntervalMs = parseIntervalMs(qualityIntervalSeconds)
      const qualityTimeoutMs = parseTimeoutMs(qualityTimeoutSeconds, 5)
      const abortController = new AbortController()
      abortControllersRef.current.set(source.id, abortController)
      let isTimeout = false
      let timer: ReturnType<typeof setTimeout> | null = null

      const timeoutPromise = new Promise<null>((resolve) => {
        timer = setTimeout(() => {
          isTimeout = true
          abortController.abort()
          resolve(null)
        }, timeoutMs)
      })

      const testPromise = testSource({
        source,
        keyword,
        qualityIntervalMs,
        qualityTimeoutMs,
        abortController,
        onProgress: (msg) => {
          commitResults((prev) =>
            prev.map((r) => (r.source === source.id ? { ...r, progress: msg } : r))
          )
        },
        testMode,
        searchMode,
        testRule,
      })

      let result = await Promise.race([testPromise, timeoutPromise])
      if (timer) clearTimeout(timer)

      if (!result) {
        result = await Promise.race([
          testPromise.catch(() => null),
          sleep(PARTIAL_RESULT_WAIT_MS).then(() => null),
        ])
      }

      if (!result) {
        sourceTestLog.event(
          `[${source.name}] 测试超时已跳过（${timeoutMs / 1000}秒）`,
          `[${source.id === 'tx' ? 'QQ' : source.id.toUpperCase()}] 测试超时已跳过`
        )
        commitResults((prev) =>
          prev.map((r) =>
            r.source === source.id
              ? {
                  ...r,
                  status: 'failed',
                  delay: null,
                  maxQuality: null,
                  message: t('setting_basic_source_test_timeout_skipped', {
                    seconds: timeoutMs / 1000,
                  }),
                  searchedSong: '',
                  progress: undefined,
                }
              : r
          )
        )
      } else if (isTimeout) {
        sourceTestLog.event(
          `[${source.name}] 测试超时，已交回已测档位`,
          `[${source.id === 'tx' ? 'QQ' : source.id.toUpperCase()}] 测试超时（已交回已测档位）`
        )
        applyResult(source.id, {
          ...result,
          message: t('setting_basic_source_test_timeout_skipped', { seconds: timeoutMs / 1000 }),
        })
      } else {
        applyResult(source.id, result)
      }

      abortControllersRef.current.delete(source.id)
      setTestingSourceId(null)
    },
    [
      applyResult,
      commitResults,
      qualityIntervalSeconds,
      qualityTimeoutSeconds,
      searchMode,
      t,
      testMode,
      testRule,
      testTimeoutSeconds,
    ]
  )

  const saveHistory = useCallback(
    async (kind: HistoryKind, title: string, coverage: string[], logMark: number) => {
      const tested = resultsRef.current.filter((result) => coverage.includes(result.source))
      if (!tested.length) return
      const logText = await readSourceTestLogSince(logMark)
      await appendSourceTestHistory({
        kind,
        title,
        coverage,
        testMode,
        searchMode,
        results: tested,
        log: logText,
      })
    },
    [searchMode, testMode]
  )

  const handleTest = useCallback(async () => {
    shouldContinueTesting.current = true
    setIsTesting(true)
    setElapsedTime(0)
    testStartTimeRef.current = Date.now()
    const logMark = await getSourceTestLogMark()

    elapsedTimerRef.current = setInterval(() => {
      const elapsed = Math.floor((Date.now() - testStartTimeRef.current) / 1000)
      setElapsedTime(elapsed)
    }, 1000)

    const platformIntervalMs = parseIntervalMs(intervalSeconds)
    const runTest = async () => {
      commitResults(() => sources.map((source) => emptyResult(source)))

      sourceTestLog.event(
        '========== source_test_start ==========',
        '========== source_test_start =========='
      )
      sources.forEach((s) => {
        sourceTestLog.event(
          `[${s.name}] 关键词: "${keywords[s.id as keyof SourceKeywords]}"`,
          `[${s.id === 'tx' ? 'QQ' : s.id.toUpperCase()}] 关键词: "${keywords[s.id as keyof SourceKeywords]}"`
        )
      })

      const markTesting = (sourceId: string, name: string) => {
        commitResults((prev) =>
          prev.map((r) =>
            r.source === sourceId
              ? {
                  ...r,
                  status: 'testing',
                  message: '',
                  searchedSong: '',
                  searchNote: undefined,
                  warnings: undefined,
                  encryptedWarnings: undefined,
                  pluginBugIssues: undefined,
                  typeDowngradeWarnings: undefined,
                  permissionWarnings: undefined,
                  fullResults: undefined,
                  fullStats: undefined,
                  maxQuality: null,
                  progress: t('setting_basic_source_test_progress', { name }),
                }
              : r
          )
        )
      }

      const markEmptyKeyword = (sourceId: string) => {
        commitResults((prev) =>
          prev.map((r) =>
            r.source === sourceId
              ? {
                  ...r,
                  status: 'failed',
                  message:
                    searchMode === 'id'
                      ? t('setting_basic_source_test_empty_id')
                      : t('setting_basic_source_test_empty_keyword'),
                }
              : r
          )
        )
      }

      const sourceTasks =
        testSpeed === 'serial'
          ? (async () => {
              for (let i = 0; i < sources.length; i++) {
                if (!shouldContinueTesting.current) return

                const source = sources[i]
                const keyword = keywords[source.id as keyof SourceKeywords]

                if (!keyword.trim()) {
                  markEmptyKeyword(source.id)
                  continue
                }

                if (i > 0 && platformIntervalMs > 0) await sleep(platformIntervalMs)

                markTesting(source.id, source.name)
                await runSingleSource(source, keyword)
              }
            })()
          : (async () => {
              const tasks = sources.map(async (source) => {
                if (!shouldContinueTesting.current) return

                const keyword = keywords[source.id as keyof SourceKeywords]

                if (!keyword.trim()) {
                  markEmptyKeyword(source.id)
                  return
                }

                markTesting(source.id, source.name)
                await runSingleSource(source, keyword)
              })
              await Promise.allSettled(tasks)
            })()

      await sourceTasks

      if (!shouldContinueTesting.current) {
        sourceTestLog.event(
          '========== 测试被用户停止 ==========',
          '========== 测试被用户停止 =========='
        )
      } else {
        sourceTestLog.event(
          '========== source_test_done ==========',
          '========== source_test_done =========='
        )
      }
      stopElapsedTimer()
      setIsTesting(false)
      setTestingSourceId(null)

      await saveHistory(
        'full',
        t('setting_basic_source_test_history_full'),
        sources.map((source) => source.id),
        logMark
      )
    }

    await runTest()
  }, [
    commitResults,
    intervalSeconds,
    keywords,
    runSingleSource,
    saveHistory,
    stopElapsedTimer,
    t,
    testSpeed,
  ])

  const handleTestSingleSource = useCallback(
    async (source: { id: SourceId; name: string }) => {
      const keyword = keywords[source.id as keyof SourceKeywords]
      if (!keyword.trim()) {
        toast(
          searchMode === 'id'
            ? t('setting_basic_source_test_enter_id', { name: source.name })
            : t('setting_basic_source_test_enter_keyword', { name: source.name })
        )
        return
      }

      const logMark = await getSourceTestLogMark()
      commitResults((prev) => {
        if (prev.length === 0) {
          return sources.map((s) => ({
            ...emptyResult(s),
            status: s.id === source.id ? 'testing' : 'pending',
          }))
        }
        return prev.map((r) => {
          if (r.source === source.id) {
            return {
              ...r,
              status: 'testing',
              message: '',
              searchedSong: '',
              searchNote: undefined,
              maxQuality: null,
              warnings: undefined,
              encryptedWarnings: undefined,
              pluginBugIssues: undefined,
              typeDowngradeWarnings: undefined,
              permissionWarnings: undefined,
              fullResults: undefined,
              fullStats: undefined,
              progress: t('setting_basic_source_test_progress', { name: source.name }),
            }
          }
          return r
        })
      })

      setTestingSourceId(source.id)
      await runSingleSource(source, keyword)
      stopElapsedTimer()

      await saveHistory(
        'single',
        t('setting_basic_source_test_history_single', { name: source.name }),
        [source.id],
        logMark
      )
    },
    [commitResults, keywords, runSingleSource, saveHistory, searchMode, stopElapsedTimer, t]
  )

  return {
    results,
    setResults: setResultsValue,
    isTesting,
    testingSourceId,
    elapsedTime,
    handleTest,
    handleTestSingleSource,
    handleStop,
  }
}
