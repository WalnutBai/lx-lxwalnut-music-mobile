import { memo, useCallback, useMemo, useRef, useState } from 'react'
import { View } from 'react-native'

import CheckBox from '@/components/common/CheckBox'
import { confirmDialog, createStyle, toast, clipboardWriteText } from '@/utils/tools'
import { setApiSource } from '@/core/apiSource'
import { useI18n } from '@/lang'
import apiSourceInfo from '@/utils/musicSdk/api-source-info'
import { useSettingValue } from '@/store/setting/hook'
import { useStatus, useUserApiList, state as userApiState } from '@/store/userApi'
import Text from '@/components/common/Text'
import {
  removeUserApi,
  setUserApiAllowShowUpdateAlert,
  setUserApiAutoUpdate,
  updateUserApisFromUrls,
} from '@/core/userApi'
import type { UserApiUpdateItemResult } from '@/utils/userApiImport'
import settingState from '@/store/setting/state'
import ScriptImportExport, {
  type ScriptImportExportType,
} from './UserApiEditModal/ScriptImportExport'
import ApiSourceByPlatform from './ApiSourceByPlatform'
import PluginCard from './PluginCard'
import UpdateAllButton from './UserApiUpdateAllButton'
import UserApiSourceUrlModal, { type UserApiSourceUrlModalType } from './UserApiSourceUrlModal'

const apiSourceList = apiSourceInfo.map((api) => ({
  id: api.id,
  name: api.name,
  disabled: api.disabled,
}))

const useActive = (id: string) => {
  const activeLangId = useSettingValue('common.apiSource')
  return useMemo(() => activeLangId == id, [activeLangId, id])
}

const BuiltInItem = ({
  id,
  name,
  change,
}: {
  id: string
  name: string
  change: (id: string) => void
}) => {
  const isActive = useActive(id)
  return (
    <CheckBox
      marginBottom={5}
      check={isActive}
      onChange={() => {
        change(id)
      }}
      need
    >
      <Text style={styles.sourceLabel}>{name}</Text>
    </CheckBox>
  )
}

const getFallbackSourceId = () => apiSourceInfo.find((api) => !api.disabled)?.id ?? ''

export default memo(() => {
  const t = useI18n()
  const list = useMemo(
    () =>
      apiSourceList.map((s) => ({
        // @ts-expect-error
        name: t(`setting_basic_source_${s.id}`) || s.name,
        id: s.id,
      })),
    [t]
  )

  const setApiSourceId = useCallback((id: string) => {
    setApiSource(id)
  }, [])
  const userApiList = useUserApiList()
  const apiStatus = useStatus()
  const apiSourceSetting = useSettingValue('common.apiSource')

  const statusText = useMemo(() => {
    if (apiStatus.status) return t('setting_basic_source_status_success')
    if (apiStatus.message == 'initing') return t('setting_basic_source_status_initing')
    return t('setting_basic_source_status_failed')
  }, [apiStatus, t])

  const scriptImportExportRef = useRef<ScriptImportExportType>(null)
  const sourceUrlModalRef = useRef<UserApiSourceUrlModalType>(null)
  const handleExport = useCallback((id: string) => {
    scriptImportExportRef.current?.export(id)
  }, [])

  const handleActiveChange = useCallback((id: string, active: boolean) => {
    setApiSource(active ? id : getFallbackSourceId())
  }, [])

  const handleToggleUpdateAlert = useCallback((id: string, enabled: boolean) => {
    void setUserApiAllowShowUpdateAlert(id, enabled)
  }, [])

  const [updatingIds, setUpdatingIds] = useState<Record<string, boolean>>({})
  const [updatingAll, setUpdatingAll] = useState(false)
  const [statusMap, setStatusMap] = useState<Record<string, UserApiUpdateItemResult>>({})

  const handleUpdateOne = useCallback(
    async (item: { id: string; name: string; sourceUrl?: string }) => {
      if (updatingIds[item.id] || updatingAll) return
      if (!item.sourceUrl?.trim()) {
        toast(t('user_api_update_no_url'))
        sourceUrlModalRef.current?.show(item.id)
        return
      }
      setUpdatingIds((prev) => ({ ...prev, [item.id]: true }))
      try {
        const { results } = await updateUserApisFromUrls([item.id])
        if (results[0]) {
          setStatusMap((prev) => ({ ...prev, [item.id]: results[0] }))
          if (results[0].status === 'updated')
            toast(t('user_api_update_done', { name: results[0].name }))
          else if (results[0].status === 'unchanged') toast(t('user_api_update_unchanged'))
        }
      } catch (error) {
        toast(
          error instanceof Error
            ? `${t('user_api_update_failed')}: ${error.message}`
            : t('user_api_update_failed')
        )
      } finally {
        setUpdatingIds((prev) => {
          const { [item.id]: _done, ...rest } = prev
          return rest
        })
      }
    },
    [t, updatingAll, updatingIds]
  )

  const handleUpdateAll = useCallback(async () => {
    if (updatingAll || !userApiList.length) return
    setUpdatingAll(true)
    const nextUpdating: Record<string, boolean> = {}
    for (const api of userApiList) nextUpdating[api.id] = true
    setUpdatingIds(nextUpdating)
    try {
      const { results, summary } = await updateUserApisFromUrls()
      setStatusMap((prev) => {
        const next = { ...prev }
        for (const item of results) next[item.id] = item
        return next
      })
      toast(
        t('user_api_update_all_done', {
          num: summary.updated,
          unchanged: summary.unchanged,
          skipped: summary.skipped,
          failed: summary.failed,
        })
      )
    } catch (error) {
      toast(
        error instanceof Error
          ? `${t('user_api_update_failed')}: ${error.message}`
          : t('user_api_update_failed')
      )
    } finally {
      setUpdatingIds({})
      setUpdatingAll(false)
    }
  }, [t, updatingAll, userApiList])

  const handleToggleAutoUpdate = useCallback(
    (id: string, enabled: boolean) => {
      void setUserApiAutoUpdate(id, enabled).catch(() => {
        toast(t('user_api_auto_update_toggle_failed'))
      })
    },
    [t]
  )

  const handleShare = useCallback(
    (homepage: string) => {
      if (!homepage) {
        toast(t('plugin_card_no_homepage'))
        return
      }
      clipboardWriteText(homepage)
      toast(t('plugin_card_share_copied'))
    },
    [t]
  )

  const handleUninstall = useCallback(
    (id: string, name: string) => {
      void confirmDialog({
        message: t('user_api_remove_tip', { name }),
        cancelButtonText: t('cancel_button_text_2'),
        confirmButtonText: t('confirm_button_text'),
        bgClose: false,
      }).then((confirm) => {
        if (!confirm) return
        void removeUserApi([id]).then(() => {
          if (settingState.setting['common.apiSource'] != id) return
          const builtinApiId = getFallbackSourceId()
          const nextPluginId = userApiState.list.find((api) => api.id !== id)?.id
          setApiSource(builtinApiId || nextPluginId || '')
        })
      })
    },
    [t]
  )

  return (
    <View>
      <View style={styles.list}>
        {list.map(({ id, name }) => (
          <BuiltInItem name={name} id={id} key={id} change={setApiSourceId} />
        ))}
      </View>
      {list.length === 0 && userApiList.length === 0 ? (
        <Text style={styles.empty} size={13}>
          {t('setting_basic_source_empty')}
        </Text>
      ) : null}
      {userApiList.length > 0 ? <ApiSourceByPlatform /> : null}
      {userApiList.length > 0 ? (
        <View style={styles.cards}>
          {userApiList.length > 1 ? (
            <UpdateAllButton
              label={updatingAll ? t('user_api_updating') : t('user_api_update_all')}
              onPress={() => {
                void handleUpdateAll()
              }}
              disabled={updatingAll}
            />
          ) : null}
          {userApiList.map((api) => {
            const itemStatus = statusMap[api.id]
            const updatingLabel = updatingIds[api.id]
              ? t('user_api_updating')
              : itemStatus
                ? itemStatus.status === 'updated'
                  ? t('user_api_status_updated')
                  : itemStatus.status === 'unchanged'
                    ? t('user_api_status_unchanged')
                    : itemStatus.status === 'skipped'
                      ? t('user_api_update_no_url')
                      : `${t('user_api_status_failed')}${
                          itemStatus.message ? `: ${itemStatus.message}` : ''
                        }`
                : undefined
            return (
              <PluginCard
                key={api.id}
                name={api.name}
                version={api.version}
                author={api.author}
                description={api.description}
                homepage={api.homepage}
                active={apiSourceSetting === api.id}
                statusLabel={apiSourceSetting === api.id ? `[${statusText}]` : ''}
                allowShowUpdateAlert={api.allowShowUpdateAlert}
                autoUpdate={Boolean(api.autoUpdate)}
                updatingLabel={updatingLabel}
                onActiveChange={(active) => {
                  handleActiveChange(api.id, active)
                }}
                onAllowUpdateAlertChange={(enabled) => {
                  handleToggleUpdateAlert(api.id, enabled)
                }}
                onAutoUpdateChange={(enabled) => {
                  handleToggleAutoUpdate(api.id, enabled)
                }}
                onUpdate={() => {
                  void handleUpdateOne(api)
                }}
                onSetSourceUrl={() => {
                  sourceUrlModalRef.current?.show(api.id, api.sourceUrl)
                }}
                onShare={() => {
                  handleShare(api.homepage)
                }}
                onUninstall={() => {
                  handleUninstall(api.id, api.name)
                }}
                onExport={() => {
                  handleExport(api.id)
                }}
              />
            )
          })}
        </View>
      ) : null}
      <ScriptImportExport ref={scriptImportExportRef} />
      <UserApiSourceUrlModal ref={sourceUrlModalRef} />
    </View>
  )
})

const styles = createStyle({
  list: {
    flexGrow: 0,
    flexShrink: 1,
  },
  cards: {
    marginTop: 2,
  },
  empty: {
    paddingVertical: 6,
  },
  sourceLabel: {},
})
