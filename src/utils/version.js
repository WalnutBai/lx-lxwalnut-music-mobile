import { httpGet } from '@/utils/request'
import { author, name } from '../../package.json'
import { downloadFile, stopDownload, temporaryDirectoryPath, privateStorageDirectoryPath, existsFile, stat } from '@/utils/fs'
import { getSupportedAbis, installApk } from '@/utils/nativeModules/utils'
import { APP_PROVIDER_NAME } from '@/config/constant'
import { log } from '@/utils/log'

const abis = ['arm64-v8a', 'armeabi-v7a', 'x86_64', 'x86', 'universal']

// 检测是否开启代理/VPN：尝试访问 github.com，3秒内响应则认为开了代理
const detectProxy = () => {
  return new Promise((resolve) => {
    const timeout = setTimeout(() => {
      resolve(false)
    }, 3000)

    httpGet(
      'https://github.com/favicon.ico',
      { timeout: 2500 },
      (err, resp) => {
        clearTimeout(timeout)
        resolve(!err && resp.statusCode === 200)
      }
    )
  })
}

// 国内代理地址
const domesticProxies = [
  'github.dpik.top',
  'github.tbap.top',
  'gh-proxy.com',
]

const releaseRepo = 'lx-lxwalnut-music-mobile'
const releaseOwner = 'WalnutBai'
const apkFileNamePrefix = 'lx-lxwalnut-music-mobile'

// 根据代理检测结果生成地址列表
const getAddressList = async () => {
  const hasProxy = await detectProxy()

  const rawUrl = 'https://raw.githubusercontent.com/WalnutBai/lx-lxwalnut-music-mobile/master/publish/version.json'

  if (hasProxy) {
    return [
      rawUrl,
      'https://cdn.jsdelivr.net/gh/WalnutBai/lx-lxwalnut-music-mobile/publish/version.json',
      'https://fastly.jsdelivr.net/gh/WalnutBai/lx-lxwalnut-music-mobile/publish/version.json',
      'https://gcore.jsdelivr.net/gh/WalnutBai/lx-lxwalnut-music-mobile/publish/version.json',
    ]
  } else {
    return [
      ...domesticProxies.map(p => `https://${p}/${rawUrl}`),
      rawUrl,
      'https://cdn.jsdelivr.net/gh/WalnutBai/lx-lxwalnut-music-mobile/publish/version.json',
      'https://fastly.jsdelivr.net/gh/WalnutBai/lx-lxwalnut-music-mobile/publish/version.json',
      'https://gcore.jsdelivr.net/gh/WalnutBai/lx-lxwalnut-music-mobile/publish/version.json',
    ]
  }
}

const request = async (url, retryNum = 0) => {
  return new Promise((resolve, reject) => {
    httpGet(
      url,
      {
        timeout: 10000,
      },
      (err, resp, body) => {
        if (err || resp.statusCode != 200) {
          ++retryNum >= 3
            ? reject(err || new Error(resp.statusMessage || resp.statusCode))
            : request(url, retryNum).then(resolve).catch(reject)
        } else resolve(body)
      }
    )
  })
}

const getDirectInfo = async (url) => {
  return request(url).then((info) => {
    if (info.version == null) throw new Error('failed')
    return info
  })
}

const getNpmPkgInfo = async (url) => {
  return request(url).then((json) => {
    if (!json.versionInfo) throw new Error('failed')
    const info = JSON.parse(json.versionInfo)
    if (info.version == null) throw new Error('failed')
    return info
  })
}

export const getVersionInfo = async (index = 0) => {
  const address = await getAddressList()
  const url = address[index]

  return getDirectInfo(url).then((info) => {
    return info
  }).catch(async (err) => {
    index++
    if (index >= address.length) throw err
    return getVersionInfo(index)
  })
}

const getTargetAbi = async () => {
  const supportedAbis = await getSupportedAbis()
  for (const abi of abis) {
    if (supportedAbis.includes(abi)) return abi
  }
  return abis[abis.length - 1]
}
let downloadJobId = null
const noop = (total, download) => {}
let apkSavePath

export const downloadNewVersion = async (version, onDownload = noop) => {
  const abi = await getTargetAbi()
  const githubUrl = `https://github.com/${releaseOwner}/${releaseRepo}/releases/download/v${version}/${apkFileNamePrefix}-v${version}-${abi}.apk`
  const apkPath = `${releaseRepo}/releases/download/v${version}/${apkFileNamePrefix}-v${version}-${abi}.apk`

  const hasProxy = await detectProxy()

  let urls
  if (hasProxy) {
    urls = [githubUrl]
  } else {
    urls = [
      ...domesticProxies.map(p => `https://${p}/https://github.com/${apkPath}`),
      githubUrl,
    ]
  }

  let savePath = privateStorageDirectoryPath + '/lx-lxwalnut-music-mobile.apk'

  if (downloadJobId) stopDownload(downloadJobId)

  let lastError = null
  for (let i = 0; i < urls.length; i++) {
    const url = urls[i]
    let downloadError = null
    let contentLength = 0
    let downloadedBytes = 0
    let httpStatus = null

    console.log('[Update] 尝试下载节点:', i + 1, url)

    try {
      const result = await new Promise((resolve, reject) => {
        const { jobId, promise } = downloadFile(url, savePath, {
          progressInterval: 500,
          connectionTimeout: 20000,
          readTimeout: 30000,
          begin({ statusCode, contentLength: len }) {
            httpStatus = statusCode
            contentLength = len
            onDownload(len, 0)
          },
          progress({ contentLength: len, bytesWritten }) {
            downloadedBytes = bytesWritten
            onDownload(len, bytesWritten)
          },
          resumable() {},
        })
        downloadJobId = jobId

        promise.then(async (result) => {
          if (downloadError) {
            reject(downloadError)
            return
          }

          const fileExists = await existsFile(savePath)

          if (!fileExists) {
            reject(new Error(`Download completed but file not found at ${savePath}`))
            return
          }

          const statInfo = await stat(savePath)

          if (statInfo.size !== contentLength && contentLength > 0) {
            log.warn(`APP download_size_mismatch id=${version} expected=${contentLength} actual=${statInfo.size} reason=conflict action=continue`)
          }

          apkSavePath = savePath
          resolve(updateApp())
        }).catch(reject)
      })

      return result
    } catch (err) {
      log.error(`APP download_update_failed url=${url} attempt=${i + 1} reason=${err?.message || err || 'unknown'}`)
      lastError = err
      continue
    }
  }

  log.error(`APP download_update_failed stage=all_urls_exhausted maxAttempts=${urls.length} reason=unknown`)
  throw lastError
}

export const updateApp = async () => {
  if (!apkSavePath) throw new Error('apk Save Path is null')

  const fileExists = await existsFile(apkSavePath)

  if (!fileExists) {
    throw new Error(`APK file not found at: ${apkSavePath}`)
  }

  await installApk(apkSavePath, APP_PROVIDER_NAME)
}
