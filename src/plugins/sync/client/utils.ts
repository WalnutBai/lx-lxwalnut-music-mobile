import { gzipString, unGzipString } from '@/utils/fs'
import BackgroundTimer from 'react-native-background-timer'

export const request = async (
  url: string,
  { timeout = 10000, ...options }: RequestInit & { timeout?: number } = {}
) => {
  const controller = new AbortController()
  let id: number | null = BackgroundTimer.setTimeout(() => {
    id = null
    controller.abort()
  }, timeout)
  return fetch(url, {
    ...options,
    signal: controller.signal,
  })
    .then(async (response) => {
      const text = await response.text()
      return {
        text,
        code: response.status,
      }
    })
    .catch((err) => {
      // console.log(err, err.code, err.message)
      throw err
    })
    .finally(() => {
      if (id == null) return
      BackgroundTimer.clearTimeout(id)
    })
}

export { generateRsaKey } from '@/utils/nativeModules/crypto'
//     'rsa',
//     {
//       modulusLength: 2048, // It holds a number. It is the key size in bits and is applicable for RSA, and DSA algorithm only.
//       publicKeyEncoding: {
//         type: 'spki', // Note the type is pkcs1 not spki
//         format: 'pem',
//       },
//       privateKeyEncoding: {
//         type: 'pkcs8', // Note again the type is set to pkcs1
//         format: 'pem',
//         // cipher: "aes-256-cbc", //Optional
//         // passphrase: "", //Optional
//       },
//     },
//     (err, publicKey, privateKey) => {
//         reject(err)
//         publicKey,
//         privateKey,
//       })
//     },
//   )
// })

export const encryptMsg = async (keyInfo: LX.Sync.KeyInfo, msg: string): Promise<string> => {
  return msg.length > 1024 ? 'cg_' + (await gzipString(msg)) : msg
}

export const decryptMsg = async (keyInfo: LX.Sync.KeyInfo, enMsg: string): Promise<string> => {
  return enMsg.substring(0, 3) == 'cg_' ? unGzipString(enMsg.replace('cg_', '')) : enMsg
  //   msg = aesDecrypt(enMsg, keyInfo.key, keyInfo.iv)
  // } catch (err) {
  //   console.log(err)
  // }
}

export const parseUrl = (href: string): LX.Sync.UrlInfo => {
  // console.log(host)
  if (href.endsWith('/')) href = href.replace(/\/$/, '')
  const httpProtocol = /^https:/.test(href) ? 'https:' : 'http:'

  console.log({
    wsProtocol: httpProtocol == 'https:' ? 'wss:' : 'ws:',
    httpProtocol,
    hostPath: href.replace(httpProtocol + '//', ''),
    href,
  })

  return {
    wsProtocol: httpProtocol == 'https:' ? 'wss:' : 'ws:',
    httpProtocol,
    hostPath: href.replace(httpProtocol + '//', ''),
    href,
  }
}

export const sendStatus = (status: LX.Sync.Status) => {
  // syncLog.log(JSON.stringify(status))
}
