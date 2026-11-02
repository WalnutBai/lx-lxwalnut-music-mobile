import { httpGet } from '@/utils/request'
import {
  downloadFile,
  stopDownload,
  privateStorageDirectoryPath,
  existsFile,
  stat,
  unlink,
} from '@/utils/fs'
import { getSupportedAbis, installApk } from '@/utils/nativeModules/utils'
import { APP_PROVIDER_NAME, RELEASE_REPO } from '@/config/constant'
import { getAccelOrder, rawFileUrl, releaseAssetUrl } from '@/utils/githubAccel'
import { log } from '@/utils/log'

const abis = ['arm64-v8a', 'armeabi-v7a', 'x86_64', 'x86', 'universal']

const apkFileNamePrefix = RELEASE_REPO

const MAX_FETCH_ATTEMPTS = 8
const MAX_DOWNLOAD_ATTEMPTS = 6
const MIN_APK_SIZE = 5 * 1024 * 1024

const versionInfoUrl = rawFileUrl('publish/version.json')

const request = async (url, retryNum = 0) => {
  return new Promise((resolve, reject) => {
    httpGet(
      url,
      {
        timeout: 10000,
      },
      (err, resp, body) => {
        if (err || resp.statusCode != 200) {
          ++retryNum >= 2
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

export const getVersionInfo = async () => {
  const candidates = await getAccelOrder(versionInfoUrl)
  const attempts = Math.min(candidates.length, MAX_FETCH_ATTEMPTS)

  let lastError = null
  for (let i = 0; i < attempts; i++) {
    const { id, url } = candidates[i]
    try {
      const info = await getDirectInfo(url)
      if (i > 0) {
        log.info(`APP version_info_source fallback=${id} attempts=${i + 1}`)
      }
      return info
    } catch (err) {
      lastError = err
    }
  }

  throw lastError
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
  const apkFileName = `${apkFileNamePrefix}-v${version}-${abi}.apk`
  const candidates = await getAccelOrder(releaseAssetUrl(version, apkFileName), { force: true })
  const urls = candidates.slice(0, MAX_DOWNLOAD_ATTEMPTS).map((candidate) => candidate.url)

  log.info(
    `APP github_accel_download_source best=${candidates[0].id} candidates=${urls.length} version=${version}`
  )

  let savePath = privateStorageDirectoryPath + '/lx-lxwalnut-music-mobile.apk'

  if (downloadJobId) stopDownload(downloadJobId)
  if (await existsFile(savePath)) await unlink(savePath).catch(() => {})

  let lastError = null
  for (let i = 0; i < urls.length; i++) {
    const url = urls[i]
    let downloadError = null
    let contentLength = 0
    let downloadedBytes = 0
    let httpStatus = null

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

        promise
          .then(async (result) => {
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

            if (statInfo.size < MIN_APK_SIZE) {
              log.error(
                `APP download_invalid_file url=${url} size=${statInfo.size} reason=too_small action=next_url`
              )
              reject(new Error(`Downloaded file is not a valid apk: ${statInfo.size} bytes`))
              return
            }

            if (statInfo.size !== contentLength && contentLength > 0) {
              log.warn(
                `APP download_size_mismatch id=${version} expected=${contentLength} actual=${statInfo.size} reason=conflict action=continue`
              )
            }

            apkSavePath = savePath
            resolve(updateApp())
          })
          .catch(reject)
      })

      return result
    } catch (err) {
      log.error(
        `APP download_update_failed url=${url} attempt=${i + 1} reason=${err?.message || err || 'unknown'}`
      )
      lastError = err
      continue
    }
  }

  log.error(
    `APP download_update_failed stage=all_urls_exhausted maxAttempts=${urls.length} reason=unknown`
  )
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
