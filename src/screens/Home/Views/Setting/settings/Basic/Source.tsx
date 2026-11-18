import { memo, useCallback, useMemo, useRef } from 'react'
import { View } from 'react-native'

import CheckBox from '@/components/common/CheckBox'
import { confirmDialog, createStyle, toast, clipboardWriteText } from '@/utils/tools'
import { setApiSource } from '@/core/apiSource'
import { useI18n } from '@/lang'
import apiSourceInfo from '@/utils/musicSdk/api-source-info'
import { useSettingValue } from '@/store/setting/hook'
import { useStatus, useUserApiList, state as userApiState } from '@/store/userApi'
import Text from '@/components/common/Text'
import { removeUserApi, setUserApiAllowShowUpdateAlert } from '@/core/userApi'
import settingState from '@/store/setting/state'
import ScriptImportExport, {
  type ScriptImportExportType,
} from './UserApiEditModal/ScriptImportExport'
import ApiSourceByPlatform from './ApiSourceByPlatform'
import PluginCard from './PluginCard'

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
  const handleExport = useCallback((id: string) => {
    scriptImportExportRef.current?.export(id)
  }, [])

  const handleActiveChange = useCallback((id: string, active: boolean) => {
    setApiSource(active ? id : getFallbackSourceId())
  }, [])

  const handleToggleUpdateAlert = useCallback((id: string, enabled: boolean) => {
    void setUserApiAllowShowUpdateAlert(id, enabled)
  }, [])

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
        // 用 then 而不是 finally：删除失败（抛错）时插件还在，绝不能把音源从它身上切走
        void removeUserApi([id]).then(() => {
          if (settingState.setting['common.apiSource'] != id) return
          /*
            ⚠️ 只能从「删除后」的列表里挑兜底，绝不能回退到刚删掉的插件；
            内置音源列表（apiSourceInfo）目前为空，所以实际几乎总是落到某个插件上。
          */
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
          {userApiList.map((api) => (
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
              onActiveChange={(active) => {
                handleActiveChange(api.id, active)
              }}
              onAllowUpdateAlertChange={(enabled) => {
                handleToggleUpdateAlert(api.id, enabled)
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
          ))}
        </View>
      ) : null}
      <ScriptImportExport ref={scriptImportExportRef} />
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
