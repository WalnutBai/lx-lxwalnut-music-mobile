
export const getMusicUrl = (..._args) => {
  const requestObj = {}
  requestObj.promise = Promise.reject(new Error('网易 Cookie 直连已禁用（CK 全部为 bug）'))
  requestObj.cancelHttp = () => {}
  return requestObj
}
