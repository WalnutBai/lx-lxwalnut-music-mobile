import { Alert } from 'react-native'
// import { exitApp } from '@/utils/common'
import { setJSExceptionHandler, setNativeExceptionHandler } from 'react-native-exception-handler'
import { log } from '@/utils/log'
import { toast } from './tools'

const errorHandler = (e: Error, isFatal: boolean) => {
  const message = e?.message || String(e)
  const stack = e?.stack || message
  const crashType = isFatal ? 'Fatal JS exception' : 'Non-fatal JS exception'
  log.error('[CrashReport] JS异常', {
    type: crashType,
    name: e?.name,
    message,
    stack,
  })
  console.error('[CrashReport] JS异常', { type: crashType, name: e?.name, message, stack })

  const excludedErrors = ["Failed to construct 'Response'"]
  if (isFatal) {
    if (excludedErrors.some((excludedError) => message.includes(excludedError))) {
      toast(
        '应用遇到了错误，如果你有固定的重现方式，请截图并在 GitHub 反馈（并附上刚才你进行了什么操作，以及"设置-错误日志"的内容）'
      )
    } else {
      Alert.alert(
        '💥Unexpected error occurred💥',
        `
  应用出 bug 了😭，以下是错误异常信息。请截图并在 GitHub 反馈（并附上刚才你进行了什么操作，以及附上"设置-错误日志"的内容）。现在应用可能会出现异常，若出现异常请尝试强制结束应用后重新启动！

  Error:
  Fatal: ${e?.name} ${message}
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
}

setJSExceptionHandler(errorHandler)

setNativeExceptionHandler((errorString) => {
  log.error('[CrashReport] Native异常', errorString)
  console.error('[CrashReport] Native异常', errorString)
}, false)
