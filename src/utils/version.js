import { httpGet } from '@/utils/request'
import { author, name } from '../../package.json'
import { downloadFile, stopDownload, temporaryDirectoryPath, privateStorageDirectoryPath, existsFile, stat } from '@/utils/fs'
import { getSupportedAbis, installApk } from '@/utils/nativeModules/utils'
import { APP_PROVIDER_NAME } from '@/config/constant'
import { log } from '@/utils/log'

const abis = ['arm64-v8a', 'armeabi-v7a', 'x86_64', 'x86', 'universal']

// 检测是否开启代理/VPN：尝试访问 github.com，3秒内响应则认为开了代理
const detectProxy = (): Promise<boolean> => {
  return new Promise((resolve) => {
    const startTime = Date.now()
    console.log('[ProxyDetect] ========== 开始检测代理 ==========')
    console.log('[ProxyDetect] 测试目标: https://github.com/favicon.ico')
    console.log('[ProxyDetect] 超时时间: 3秒')

    const timeout = setTimeout(() => {
      const elapsed = Date.now() - startTime
      console.log(`[ProxyDetect] ❌ 检测超时 (${elapsed}ms)，判定为: 未开代理`)
      console.log('[ProxyDetect] ========== 检测完成 ==========')
      resolve(false)
    }, 3000)

    httpGet(
      'https://github.com/favicon.ico',
      { timeout: 2500 },
      (err, resp) => {
        clearTimeout(timeout)
        const elapsed = Date.now() - startTime
        const success = !err && resp.statusCode === 200
        console.log(`[ProxyDetect] 响应时间: ${elapsed}ms`)
        console.log(`[ProxyDetect] 状态码: ${resp?.statusCode || 'N/A'}`)
        console.log(`[ProxyDetect] 错误: ${err?.message || '无'}`)
        console.log(`[ProxyDetect] ✅ 检测结果: ${success ? '已开启代理/VPN' : '未开代理'}`)
        console.log('[ProxyDetect] ========== 检测完成 ==========')
        resolve(success)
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
  console.log(`[Update] 代理检测: ${hasProxy ? '已开启代理/VPN' : '未开启代理'}`)

  const rawUrl = 'https://raw.githubusercontent.com/WalnutBai/lx-lxwalnut-music-mobile/master/publish/version.json'

  if (hasProxy) {
    // 开了代理：直连 github.com 优先，跳过国内代理
    console.log('[Update] 使用直连模式')
    return [
      rawUrl,
      'https://cdn.jsdelivr.net/gh/WalnutBai/lx-lxwalnut-music-mobile/publish/version.json',
      'https://fastly.jsdelivr.net/gh/WalnutBai/lx-lxwalnut-music-mobile/publish/version.json',
      'https://gcore.jsdelivr.net/gh/WalnutBai/lx-lxwalnut-music-mobile/publish/version.json',
    ]
  } else {
    // 未开代理：国内代理优先
    console.log('[Update] 使用国内加速模式')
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
  const nodeNum = index + 1
  console.log('[Version] 尝试节点:', nodeNum, url)

  return getDirectInfo(url).then((info) => {
    console.log('[Version] 成功节点:', nodeNum, url)
    return info
  }).catch(async (err) => {
    console.log('[Version] 节点失败:', nodeNum, '| 原因:', err.message || err)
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
  console.log(`[Update] 代理检测: ${hasProxy ? '已开启代理/VPN' : '未开启代理'}`)

  let urls
  if (hasProxy) {
    console.log('[Update] 使用直连模式')
    urls = [githubUrl]
  } else {
    console.log('[Update] 使用国内加速模式')
    urls = [
      ...domesticProxies.map(p => `https://${p}/https://github.com/${apkPath}`),
      githubUrl,
    ]
  }

  let savePath = privateStorageDirectoryPath + '/lx-lxwalnut-music-mobile.apk'

  console.log('[Update] 下载地址列表:')
  urls.forEach((url, i) => console.log(`  [${i + 1}]`, url))
  console.log('[Update] 目标架构:', abi)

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
            log.info(`[Update] Download begin, statusCode: ${statusCode}, contentLength: ${len}`)
            contentLength = len
            if (statusCode !== 200 && statusCode !== 206) {
              downloadError = new Error(`HTTP error ${statusCode}`)
              log.error(`[Update] HTTP error: ${statusCode}`)
            }
            onDownload(len, 0)
          },
          progress({ contentLength: len, bytesWritten }) {
            downloadedBytes = bytesWritten
            log.info(`[Update] Download progress: ${bytesWritten}/${len} (${((bytesWritten/len)*100).toFixed(1)}%)`)
            onDownload(len, bytesWritten)
          },
          resumable() {
            log.info(`[Update] Download is resumable`)
          },
        })
        downloadJobId = jobId

        promise.then(async (result) => {
          if (downloadError) {
            reject(downloadError)
            return
          }

          console.log('[Update] 下载完成节点:', i + 1, '文件大小:', contentLength)
          log.info(`[Update] Download completed, checking file exists...`)
          const fileExists = await existsFile(savePath)
          log.info(`[Update] File exists: ${fileExists}`)

          if (!fileExists) {
            reject(new Error(`Download completed but file not found at ${savePath}`))
            return
          }

          const statInfo = await stat(savePath)
          log.info(`[Update] File stats: ${JSON.stringify(statInfo)}`)

          if (statInfo.size !== contentLength && contentLength > 0) {
            log.warn(`[Update] File size mismatch: expected ${contentLength}, got ${statInfo.size}`)
          }

          apkSavePath = savePath
          resolve(updateApp())
        }).catch(reject)
      })

      return result
    } catch (err) {
      console.log('[Update] 下载失败节点:', i + 1, err?.message || err)
      log.error(`[Update] Download failed from ${url}:`, err?.message || err)
      lastError = err
      continue
    }
  }

  console.log('[Update] 所有下载节点均失败')
  log.error(`[Update] All download URLs failed`)
  throw lastError
}

export const updateApp = async () => {
  log.info(`[Update] updateApp called, apkSavePath: ${apkSavePath}`)
  if (!apkSavePath) throw new Error('apk Save Path is null')
  
  const fileExists = await existsFile(apkSavePath)
  log.info(`[Update] APK file exists before install: ${fileExists}`)
  
  if (!fileExists) {
    throw new Error(`APK file not found at: ${apkSavePath}`)
  }
  
  log.info(`[Update] Installing APK from: ${apkSavePath}`)
  await installApk(apkSavePath, APP_PROVIDER_NAME)
}
