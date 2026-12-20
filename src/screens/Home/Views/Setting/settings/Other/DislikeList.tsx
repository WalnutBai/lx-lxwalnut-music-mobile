import { memo, useRef } from 'react'
import { View } from 'react-native'
import { toast } from '@/utils/tools'
import { useI18n } from '@/lang'
import Text from '@/components/common/Text'
import { state, useRuleNum } from '@/store/dislikeList'
import ClassicSubTitle from '../../components/ClassicSubTitle'
import AkButton from '../../prts/AkButton'
import { useAk } from '../../prts/useAk'
import DislikeEditModal, { type DislikeEditModalType } from './DislikeEditModal'
import { overwirteDislikeInfo } from '@/core/dislikeList'

export default memo(() => {
  const t = useI18n()
  const { ak, s } = useAk()
  const modalRef = useRef<DislikeEditModalType>(null)
  const ruleNum = useRuleNum()

  const handleShow = () => {
    modalRef.current?.show(state.dislikeInfo.rules)
  }

  const handleSave = async (rules: string) => {
    if (state.dislikeInfo.rules.trim() == rules.trim()) return
    await overwirteDislikeInfo(rules)
    toast(t('setting__other_dislike_list_saved_tip'))
  }

  return (
    <ClassicSubTitle title={t('setting__other_dislike_list')}>
      <View
        style={{
          minHeight: s(30),
          flexDirection: 'row',
          alignItems: 'center',
          paddingLeft: s(16),
          paddingRight: s(12),
        }}
      >
        <Text size={14} color={ak.fg} numberOfLines={1} style={{ flex: 1 }}>
          {t('setting__other_dislike_list_label', { num: ruleNum })}
        </Text>
        <AkButton size="sm" onPress={handleShow}>
          {t('setting_other_dislike_list_show_btn')}
        </AkButton>
      </View>
      <DislikeEditModal ref={modalRef} onSave={handleSave} />
    </ClassicSubTitle>
  )
})
