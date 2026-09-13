import { memo, useMemo } from 'react'
import { StyleSheet, View } from 'react-native'
import DorpDownMenu from '@/components/common/DorpDownMenu'
import Text from '@/components/common/Text'
import { useSettingValue } from '@/store/setting/hook'
import { useUserApiList } from '@/store/userApi'
import { updateSetting } from '@/core/common'
import { refreshUserApiRoutes, setUserApi } from '@/core/userApi'
import { useI18n } from '@/lang'

const SOURCES: LX.OnlineSource[] = ['kw', 'kg', 'tx', 'wy', 'mg', 'qs']

export default memo(() => {
  const t = useI18n()
  const mode = useSettingValue('common.apiSourceMode')
  const defaultApiId = useSettingValue('common.apiSource')
  const bySource = useSettingValue('common.apiSourceBySource')
  const userApis = useUserApiList()

  const modeMenus = useMemo(
    () => [
      { action: 'global', label: '全局插件' },
      { action: 'platform', label: '单个平台设置' },
    ],
    []
  )
  const pluginMenus = useMemo(
    () => [
      { action: '', label: '跟随默认插件' },
      ...userApis.map((api) => ({ action: api.id, label: api.name })),
    ],
    [userApis]
  )
  const pluginNameById = useMemo(
    () => Object.fromEntries(userApis.map((api) => [api.id, api.name])) as Record<string, string>,
    [userApis]
  )

  const updateMode = (nextMode: 'global' | 'platform') => {
    updateSetting({ 'common.apiSourceMode': nextMode })
    refreshUserApiRoutes()
  }

  const updateSourcePlugin = (source: LX.OnlineSource, apiId: string) => {
    const next = { ...bySource }
    if (apiId) next[source] = apiId
    else delete next[source]
    updateSetting({ 'common.apiSourceBySource': next })
    // 插件 init 失败或等待就绪超时都会 reject，必须兜底，否则产生未处理的 Promise 拒绝
    if (apiId)
      void setUserApi(apiId)
        .catch(() => {})
        .finally(refreshUserApiRoutes)
    else refreshUserApiRoutes()
  }

  return (
    <View style={styles.container}>
      <View style={styles.row}>
        <Text>插件模式</Text>
        <DorpDownMenu
          menus={modeMenus}
          activeId={mode}
          onPress={({ action }) => updateMode(action as 'global' | 'platform')}
        >
          <View style={styles.picker}>
            <Text numberOfLines={1}>{mode === 'global' ? '全局插件' : '单个平台设置'}</Text>
          </View>
        </DorpDownMenu>
      </View>
      {mode === 'platform'
        ? SOURCES.map((source) => {
            const selectedId = bySource[source] || ''
            const label = selectedId ? pluginNameById[selectedId] || '插件已删除' : '跟随默认插件'
            return (
              <View style={styles.row} key={source}>
                <Text>{t(`source_real_${source}`)}</Text>
                <DorpDownMenu
                  menus={pluginMenus}
                  activeId={selectedId}
                  onPress={({ action }) => updateSourcePlugin(source, action)}
                >
                  <View style={styles.picker}>
                    <Text numberOfLines={1}>{label}</Text>
                  </View>
                </DorpDownMenu>
              </View>
            )
          })
        : null}
      {mode === 'platform' && !defaultApiId ? (
        <Text size={12}>未单独选择的平台需要先设置一个默认插件。</Text>
      ) : null}
    </View>
  )
})

const styles = StyleSheet.create({
  container: { gap: 8, marginTop: 10 },
  row: {
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  picker: {
    minWidth: 140,
    maxWidth: 210,
    paddingHorizontal: 10,
    paddingVertical: 7,
    alignItems: 'center',
  },
})
