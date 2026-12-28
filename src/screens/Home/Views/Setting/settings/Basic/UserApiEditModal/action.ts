import { importUserApi } from '@/core/userApi'
import { readFile, writeFile } from '@/utils/fs'
import { getUserApiScript, getUserApiList } from '@/utils/data'
import { log } from '@/utils/log'
import { toast } from '@/utils/tools'

export const handleImportScript = async (script: string, sourceUrl?: string) => {
  await importUserApi(script, sourceUrl)
    .then((imported) => {
      toast(global.i18n.t(imported ? 'user_api_import_success_tip' : 'user_api_import_duplicate_tip'))
    })
    .catch((error: any) => {
      log.error('ACCOUNT user_api_import_failed stage=import reason=unknown', error.stack)
      toast(global.i18n.t('user_api_import_failed_tip', { message: error.message }), 'long')
    })
}

export const handleImportLocalFiles = async (paths: string[]) => {
  let success = 0
  let failed = 0
  let skipped = 0
  for (const path of paths) {
    try {
      const script = await readFile(path)
      if (script == null) throw new Error('Read file failed')
      if (await importUserApi(script)) success++
      else skipped++
    } catch (error: unknown) {
      failed++
      log.error(
        'ACCOUNT user_api_import_failed stage=import reason=unknown',
        error instanceof Error ? (error.stack ?? error.message) : String(error)
      )
    }
  }
  toast(
    global.i18n.t(
      skipped ? 'user_api_import_batch_skipped_tip' : failed ? 'user_api_import_batch_partial_tip' : 'user_api_import_batch_success_tip',
      { success, failed, skipped }
    ),
    failed ? 'long' : 'short'
  )
}

export const handleExportUserApi = async (apiId: string, path: string) => {
  try {
    const script = await getUserApiScript(apiId)
    const apiList = await getUserApiList()
    const apiInfo = apiList.find((api) => api.id === apiId)

    if (!apiInfo) {
      throw new Error('API not found')
    }

    const fileName = `${apiInfo.name}.js`
    const fullPath = path.endsWith('/') ? `${path}${fileName}` : `${path}/${fileName}`

    await writeFile(fullPath, script)
    toast(global.i18n.t('user_api_export_success_tip'))
  } catch (error: any) {
    log.error('ACCOUNT user_api_export_failed stage=export reason=unknown', error.stack)
    toast(global.i18n.t('user_api_export_failed_tip', { message: error.message }), 'long')
  }
}
