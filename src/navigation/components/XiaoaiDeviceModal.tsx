import { useState } from 'react'
import { View, ScrollView, TouchableOpacity } from 'react-native'
import { Navigation } from 'react-native-navigation'

import { createStyle, toast } from '@/utils/tools'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import Text from '@/components/common/Text'
import ModalContent from './ModalContent'

interface XiaomiDeviceOption {
  did: string
  name: string
}

const XiaoaiDeviceModal = ({
  componentId,
  devices,
}: {
  componentId: string
  devices: XiaomiDeviceOption[]
}) => {
  const theme = useTheme()
  const t = useI18n()
  const [isVisible, setIsVisible] = useState(true)
  const currentDid = useSettingValue('common.xiaomusic_did')

  const handleClose = () => {
    setIsVisible(false)
    setTimeout(() => {
      Navigation.dismissOverlay(componentId)
    }, 100)
  }

  const handleSelect = (did: string, name: string) => {
    updateSetting({ 'common.xiaomusic_did': did })
    toast(`${t('xiaomusic_device_selected')}${name}`)
    handleClose()
  }

  if (!isVisible) return null

  return (
    <ModalContent>
      <View style={styles.main}>
        <Text style={[styles.title, { color: theme['c-font'] }]}>
          {t('xiaomusic_select_device')}
        </Text>
        <ScrollView style={styles.content} keyboardShouldPersistTaps={'always'}>
          {devices.map((d) => {
            const selected = d.did === currentDid
            return (
              <TouchableOpacity
                key={d.did}
                style={[
                  styles.item,
                  { backgroundColor: selected ? theme['c-primary-light-100-alpha-200'] : 'transparent' },
                ]}
                onPress={() => handleSelect(d.did, d.name)}
                activeOpacity={0.6}
              >
                <View style={styles.itemMain}>
                  <Text style={[styles.itemName, { color: theme['c-font'] }]} numberOfLines={1}>{d.name}</Text>
                  <Text style={[styles.itemDid, { color: theme['c-font-label'] }]} numberOfLines={1}>{d.did}</Text>
                </View>
                {selected ? <Text style={{ color: theme['c-primary-font'] }}>{t('xiaomusic_device_current')}</Text> : null}
              </TouchableOpacity>
            )
          })}
        </ScrollView>
      </View>
      <View style={styles.btns}>
        <TouchableOpacity
          style={[styles.actionBtn, { backgroundColor: theme['c-button-background'] }]}
          onPress={handleClose}
        >
          <Text color={theme['c-button-font']}>{t('xiaomusic_got_it')}</Text>
        </TouchableOpacity>
      </View>
    </ModalContent>
  )
}

const styles = createStyle({
  main: {
    flexShrink: 1,
    marginTop: 15,
    marginLeft: 15,
    marginRight: 15,
    marginBottom: 10,
  },
  content: {
    flexGrow: 0,
    maxHeight: 340,
  },
  title: {
    fontSize: 18,
    textAlign: 'center',
    marginBottom: 15,
    fontWeight: 'bold',
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: 10,
    paddingBottom: 10,
    paddingLeft: 10,
    paddingRight: 10,
    borderRadius: 4,
    marginBottom: 8,
  },
  itemMain: {
    flex: 1,
    marginRight: 10,
  },
  itemName: {
    fontSize: 16,
    fontWeight: 'bold',
  },
  itemDid: {
    fontSize: 12,
    marginTop: 4,
  },
  btns: {
    paddingBottom: 15,
    paddingLeft: 15,
    paddingRight: 15,
  },
  actionBtn: {
    paddingTop: 10,
    paddingBottom: 10,
    alignItems: 'center',
    borderRadius: 4,
  },
})

export default XiaoaiDeviceModal
