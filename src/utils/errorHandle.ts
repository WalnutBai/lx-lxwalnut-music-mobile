import { Alert } from 'react-native'
// import { exitApp } from '@/utils/common'
import { setJSExceptionHandler, setNativeExceptionHandler } from 'react-native-exception-handler'
import { log } from '@/utils/log'
import { toast } from './tools'

/**
 * 把任意被抛出的东西描述成 {name, message, stack}。
 *
 * ⚠️ 不能像以前那样只写 `e?.message || String(e)`：
 *   - 代码里 `throw 'some string'` 或 `Promise.reject('x')` 时 `e` 是**字符串**，
 *     `e.message`/`e.name`/`e.stack` 全是 undefined ⇒ 记录里只剩一行原文，
 *     连「不是 Error」这件事都看不出来；
 *   - 被桥接层塞进来的**普通对象**（只有 message、没有 name）也会丢掉自有键，
 *     事后完全无法判断它是什么。
 * 这里把自有键名一并带上，保证「看起来正常但毫无信息」的记录不再出现。
 * 2026-09-19 由一条 `[CrashReport] JS异常` 假记录（message/stack 都等于标签本身）定位。
 */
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

/**
 * ⚠️ **绝不能用 `console.error` 汇报崩溃。**
 *
 * `react-native-exception-handler` 装上 handler 之后会把 `console.error` 包一层：
 *   console.error = (...args) => { ErrorUtils.reportError(...args); 原 console.error(...args) }
 * 而 `ErrorUtils.reportError(x)` 会同步回调**全局 handler**（也就是下面这个 errorHandler），
 * 参数只取第一个实参。于是「用 console.error 汇报崩溃」会把标签字符串
 * `'[CrashReport] JS异常'` 再当成一次异常丢回来，自产一条
 *   {"type":"Non-fatal JS exception","message":"[CrashReport] JS异常","stack":"[CrashReport] JS异常"}
 * （没有 name、message 与 stack 都等于标签）的**假记录**，真错误反而被它盖住。
 * 另外 RN 自己的 ExceptionsManager 也会把每次 `console.error` 的实参拼成 SyntheticError 再上报一次。
 * ⇒ 诊断信息走 `console.log`（Metro / logcat 照样看得到，不触发任何上报），
 *   持久化仍走 `log.error`（只写 error.log 文件、不经过 console）。
 */
let isReporting = false

const errorHandler = (e: Error, isFatal: boolean) => {
  const detail = describeError(e)
  const crashType = isFatal ? 'Fatal JS exception' : 'Non-fatal JS exception'

  if (isReporting) {
    // 重入 = 有人把我们的上报又当成新异常丢了回来。只留一行痕迹，绝不继续放大。
    log.error(`CRASH crash_report_ignored handler=js_exception type="${crashType}" name="${detail.name}" message="${detail.message}"`, detail.stack)
    return
  }
  isReporting = true
  try {
    const payload = { type: crashType, ...detail }
    log.error(`CRASH crash_report handler=js_exception type="${crashType}" name="${detail.name}" message="${detail.message}"`, detail.stack)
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
          `
  应用出 bug 了😭，以下是错误异常信息。请截图并在 GitHub 反馈（并附上刚才你进行了什么操作，以及附上"设置-错误日志"的内容）。现在应用可能会出现异常，若出现异常请尝试强制结束应用后重新启动！

  Error:
  Fatal: ${detail.name} ${detail.message}
  `,
          [
            {
              text: '关闭 (Close)',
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

/*
  ⚠️ 未传第二个参数（allowedInDevMode）⇒ 默认 false ⇒ **只在 release 包里安装**。
  dev（Metro）下用的是 RN 自带的 handler（红屏 / LogBox），所以
  「设置 → 错误日志」里出现 `[CrashReport]` 条目 = 那次运行是 release 包，别在 dev 会话里找它。
*/
setJSExceptionHandler(errorHandler)

setNativeExceptionHandler((errorString) => {
  log.error('CRASH crash_report handler=native_exception', errorString)
  console.log('CRASH_REPORT event=native_exception', errorString)
}, false)
