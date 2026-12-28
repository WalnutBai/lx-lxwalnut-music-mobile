import { Alert } from 'react-native'
import { setJSExceptionHandler, setNativeExceptionHandler } from 'react-native-exception-handler'
import { crashLog } from '@/utils/log'
import { localizeZhTw } from '@/lang/zhTw'
import { toast } from './tools'

const describeError = (e: unknown): { name: string; message: string; stack: string } => {
  if (e instanceof Error) {
    return { name: e.name, message: e.message, stack: e.stack || '(无 stack)' }
  }
  if (e === null || e === undefined) {
    return { name: `(${String(e)} 被抛出)`, message: String(e), stack: '(无 stack)' }
  }
  if (typeof e !== 'object') {
    return {
      name: `(${typeof e} 被抛出)`,
      message: String(e),
      stack: `(无 stack —— 代码里 throw 了 ${typeof e} 而不是 Error)`,
    }
  }

  let ownKeys: string[] = []
  try {
    ownKeys = Object.getOwnPropertyNames(e)
  } catch {
    ownKeys = []
  }
  let json = ''
  try {
    json = JSON.stringify(e) ?? ''
  } catch (err) {
    json = `(JSON 序列化失败：${String(err)})`
  }
  const record = e as Record<string, unknown>
  const name = typeof record.name === 'string' && record.name ? record.name : ''
  const message = typeof record.message === 'string' && record.message ? record.message : ''
  const stack = typeof record.stack === 'string' && record.stack ? record.stack : ''
  return {
    name: name || `(非 Error 对象被抛出，自有键: ${ownKeys.join(', ') || '无'})`,
    message: message || json || `(无 message，自有键: ${ownKeys.join(', ') || '无'})`,
    stack: stack || '(无 stack)',
  }
}

let isReporting = false

const errorHandler = (e: Error, isFatal: boolean) => {
  const detail = describeError(e)
  const crashType = isFatal ? 'Fatal JS exception' : 'Non-fatal JS exception'

  if (isReporting) {
    crashLog(
      `CRASH crash_report_ignored handler=js_exception type="${crashType}" name="${detail.name}" message="${detail.message}"`,
      detail.stack
    )
    return
  }
  isReporting = true
  try {
    const payload = { type: crashType, ...detail }
    crashLog(
      `CRASH crash_report handler=js_exception type="${crashType}" name="${detail.name}" message="${detail.message}"`,
      detail.stack
    )
    console.log('CRASH_REPORT event=js_exception', payload)

    const excludedErrors = ["Failed to construct 'Response'"]
    if (isFatal) {
      if (excludedErrors.some((excludedError) => detail.message.includes(excludedError))) {
        toast(
          '应用遇到了错误，如果你有固定的重现方式，请截图并在 GitHub 反馈（并附上刚才你进行了什么操作，以及"设置-错误日志"的内容）'
        )
      } else {
        Alert.alert(
          '💥Unexpected error occurred💥',
          localizeZhTw(`
  应用出 bug 了😭，以下是错误异常信息。请截图并在 GitHub 反馈（并附上刚才你进行了什么操作，以及附上"设置-错误日志"的内容）。现在应用可能会出现异常，若出现异常请尝试强制结束应用后重新启动！

  Error:
  Fatal: ${detail.name} ${detail.message}
  `),
          [
            {
              text: localizeZhTw('关闭 (Close)'),
              onPress: () => {},
            },
          ]
        )
      }
    }
  } finally {
    isReporting = false
  }
}

setJSExceptionHandler(errorHandler, true)

setNativeExceptionHandler((errorString) => {
  crashLog('CRASH crash_report handler=native_exception', errorString)
  console.log('CRASH_REPORT event=native_exception', errorString)
}, false)
