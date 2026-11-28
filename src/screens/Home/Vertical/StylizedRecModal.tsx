import { memo, useCallback, useEffect, useState } from 'react'
import { Modal, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native'

import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import { useTheme } from '@/store/theme/hook'
import { createStyle, toast } from '@/utils/tools'
import { useI18n } from '@/lang'
import {
  STYLIZED_CATEGORIES,
  STYLIZED_CATEGORY_NAMES,
  loadStylizedSelection,
  saveStylizedSelection,
  tagLimit,
  type StylizedSelection,
} from './stylizedRec'

interface Props {
  visible: boolean
  onClose: () => void
  onConfirm: (selection: StylizedSelection) => void
}

export default memo(({ visible, onClose, onConfirm }: Props) => {
  const theme = useTheme()
  const t = useI18n()
  const [category, setCategory] = useState(STYLIZED_CATEGORY_NAMES[0])
  const [tagIds, setTagIds] = useState<number[]>([])

  useEffect(() => {
    if (!visible) return
    void loadStylizedSelection().then((saved) => {
      const name = saved
        ? STYLIZED_CATEGORY_NAMES.find(
            (item) => STYLIZED_CATEGORIES[item].categoryId === saved.categoryId
          )
        : undefined
      if (!saved || !name) {
        setCategory(STYLIZED_CATEGORY_NAMES[0])
        setTagIds([])
        return
      }
      setCategory(name)
      setTagIds(saved.tagIds)
    })
  }, [visible])

  const current = STYLIZED_CATEGORIES[category]

  const handlePickCategory = useCallback((name: string) => {
    setCategory(name)
    setTagIds([])
  }, [])

  const handlePickTag = useCallback(
    (tagId: number) => {
      const limit = tagLimit(category)
      setTagIds((prev) => {
        if (prev.includes(tagId)) return prev.filter((id) => id !== tagId)
        if (limit === 1) return [tagId]
        if (prev.length >= limit) {
          toast(t('stylized_tag_limit', { num: limit }))
          return prev
        }
        return [...prev, tagId]
      })
    },
    [category, t]
  )

  const handleConfirm = useCallback(() => {
    if (!tagIds.length) {
      toast(t('stylized_tag_required'))
      return
    }
    const selection = { categoryId: current.categoryId, tagIds }
    void saveStylizedSelection(selection).then(() => onConfirm(selection))
  }, [current.categoryId, onConfirm, t, tagIds])

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={styles.overlay}>
        <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={onClose} />
        <View style={[styles.panel, { backgroundColor: theme['c-popup-background'] }]}>
          <View style={[styles.header, { borderBottomColor: theme['c-border-background'] }]}>
            <Text size={16} style={styles.title} numberOfLines={1}>
              {t('home_wy_stylized_rec')}
            </Text>
            <TouchableOpacity style={styles.closeBtn} activeOpacity={0.6} onPress={onClose}>
              <Icon name="close" size={14} color={theme['c-font-label']} />
            </TouchableOpacity>
          </View>

          <View style={styles.body}>
            <ScrollView
              style={[styles.categoryList, { borderRightColor: theme['c-border-background'] }]}
              contentContainerStyle={styles.categoryListContent}
              showsVerticalScrollIndicator={false}
            >
              {STYLIZED_CATEGORY_NAMES.map((name) => {
                const selected = name === category
                return (
                  <TouchableOpacity
                    key={name}
                    activeOpacity={0.7}
                    onPress={() => handlePickCategory(name)}
                    style={[
                      styles.categoryItem,
                      selected ? { backgroundColor: theme['c-primary-alpha-200'] } : null,
                    ]}
                  >
                    <Text
                      size={13}
                      color={selected ? theme['c-primary-font'] : theme['c-font-label']}
                      numberOfLines={1}
                    >
                      {name}
                    </Text>
                  </TouchableOpacity>
                )
              })}
            </ScrollView>

            <ScrollView style={styles.tagScroll} contentContainerStyle={styles.tagScrollContent}>
              <Text size={11} color={theme['c-font-label']} style={styles.hint}>
                {current.single
                  ? t('stylized_hint_single')
                  : t('stylized_hint_multi', { num: tagLimit(category) })}
              </Text>
              <View style={styles.tags}>
                {Object.entries(current.tags).map(([name, tagId]) => {
                  const selected = tagIds.includes(tagId)
                  return (
                    <TouchableOpacity
                      key={String(tagId)}
                      activeOpacity={0.7}
                      onPress={() => handlePickTag(tagId)}
                      style={[
                        styles.tag,
                        {
                          borderColor: selected ? theme['c-primary'] : theme['c-border-background'],
                          backgroundColor: selected ? theme['c-primary'] : 'transparent',
                        },
                      ]}
                    >
                      <Text size={12} color={selected ? theme['c-on-primary'] : theme['c-font']}>
                        {name}
                      </Text>
                    </TouchableOpacity>
                  )
                })}
              </View>
            </ScrollView>
          </View>

          <View style={[styles.footer, { borderTopColor: theme['c-border-background'] }]}>
            <TouchableOpacity style={styles.btn} activeOpacity={0.7} onPress={onClose}>
              <Text size={13} color={theme['c-font-label']}>
                {t('cancel')}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.btn, styles.btnPrimary, { backgroundColor: theme['c-primary'] }]}
              activeOpacity={0.8}
              onPress={handleConfirm}
            >
              <Text size={13} color={theme['c-on-primary']}>
                {t('confirm')}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  )
})

const styles = createStyle({
  overlay: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  panel: {
    width: '88%',
    maxWidth: 420,
    height: '68%',
    borderRadius: 16,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 16,
    paddingRight: 8,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  title: {
    flex: 1,
    fontWeight: '600',
  },
  closeBtn: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    flex: 1,
    flexDirection: 'row',
  },
  categoryList: {
    width: 92,
    flexGrow: 0,
    borderRightWidth: StyleSheet.hairlineWidth,
  },
  categoryListContent: {
    paddingVertical: 6,
  },
  categoryItem: {
    paddingVertical: 13,
    alignItems: 'center',
  },
  tagScroll: {
    flex: 1,
  },
  tagScrollContent: {
    padding: 14,
  },
  hint: {
    marginBottom: 10,
  },
  tags: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  tag: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    marginRight: 8,
    marginBottom: 8,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  btn: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 999,
    marginLeft: 8,
  },
  btnPrimary: {
    paddingHorizontal: 22,
  },
})
