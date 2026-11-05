import { useCallback, useEffect, useState, type ReactNode } from 'react'

import { Modal, ScrollView, TouchableOpacity, View } from 'react-native'

import Text from './Text'
import ModalContent from '@/navigation/components/ModalContent'
import { useTheme } from '@/store/theme/hook'
import { createStyle } from '@/utils/tools'

export interface PageModalButton {
  text: string
  /** 主色实心按钮（默认关闭仍用普通底色，和公告一致） */
  primary?: boolean
  disabled?: boolean
  onPress?: () => void
  /** 内置翻页：交给 PageModal 处理，不用自己算页码 */
  action?: 'prev' | 'next' | 'close'
}

interface Props {
  visible: boolean
  onClose: () => void
  /** 顶部居中标题（可带 emoji） */
  title?: string
  /** 每一页的内容；多于一页时自动出「上一页 / 下一页」与页码 */
  pages?: ReactNode[]
  /** 不分页时的内容（`pages` 为空时使用） */
  children?: ReactNode
  /** 底部按钮；不传时默认只有一颗「关闭」 */
  buttons?: PageModalButton[]
}

/**
 * 「公告」样式的通用弹窗（2026-11-04）。
 *
 * ⚠️ 这里的外观**必须以公告弹窗原样为准**，不要另起一套：
 * - 外壳直接复用 `navigation/components/ModalContent`（遮罩 rgba(50,50,50,.3)、卡片圆角 4、
 *   顶部 20 高的 `c-primary-light-100-alpha-100` 色条、maxWidth 90% / minWidth 320 / maxHeight 78%）；
 * - 标题 18 加粗居中、下间距 15；正文滚动区 maxHeight 250；
 * - 页码居中 `1 / 2`；
 * - 按钮行：`padding 15` + `marginTop 10`，每颗 `flex 1 / minWidth 80 / 圆角 4 / 上下 10 左右 8`，
 *   底色 `c-button-background`，主按钮 `c-primary` + `c-on-primary`，禁用压到 0.45。
 *
 * 用户 2026-11-04 明确骂过一次「把公告风格改成了更新风格」—— 之前这层用了圆角 16 的卡片、
 * 44 高的胶囊按钮和右上角 X，那是另一套。改样式请以 `AnnouncementModal` 的样式表为准。
 */
export default ({ visible, onClose, title, pages, children, buttons }: Props) => {
  const theme = useTheme()

  const total = pages?.length ?? 0
  const isMultiPage = total > 1
  const [page, setPage] = useState(0)

  // 每次重新打开都回到第一页
  useEffect(() => {
    if (visible) setPage(0)
  }, [visible])

  const goPrev = useCallback(() => setPage((p) => Math.max(0, p - 1)), [])
  const goNext = useCallback(() => setPage((p) => Math.min(total - 1, p + 1)), [total])

  const resolvedButtons: PageModalButton[] = buttons?.length
    ? buttons
    : isMultiPage
      ? [
          { text: '上一页', action: 'prev', disabled: page === 0 },
          { text: '下一页', action: 'next', disabled: page === total - 1 },
          { text: '关闭', action: 'close' },
        ]
      : [{ text: '关闭', action: 'close' }]

  const renderButton = (btn: PageModalButton, index: number) => {
    const disabled =
      btn.disabled ||
      (btn.action === 'prev' && page === 0) ||
      (btn.action === 'next' && page === total - 1)

    return (
      <TouchableOpacity
        key={`${btn.text}-${index}`}
        style={[
          styles.actionBtn,
          {
            backgroundColor: btn.primary
              ? theme['c-primary']
              : theme['c-button-background'],
            opacity: disabled ? 0.45 : 1,
          },
        ]}
        activeOpacity={0.7}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel={btn.text}
        onPress={() => {
          if (btn.action === 'prev') return goPrev()
          if (btn.action === 'next') return goNext()
          if (btn.action === 'close') return onClose()
          btn.onPress?.()
        }}
      >
        <Text
          color={btn.primary ? theme['c-on-primary'] : theme['c-button-font']}
          numberOfLines={1}
        >
          {btn.text}
        </Text>
      </TouchableOpacity>
    )
  }

  const body = isMultiPage ? pages?.[page] ?? null : children

  return (
    <Modal
      transparent
      visible={visible}
      /*
        `animationType="none"`：展开动画由内部的 `ModalContent` 统一做
        （scale 0.92 → 1 + 淡入），这里再加一层 fade 会变成"闪两下"。
        2026-11-04 用户要求弹窗要"展开"出场、且不要遮罩层。
      */
      animationType="none"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <ModalContent>
        <View style={styles.main}>
          {title ? (
            <Text style={[styles.title, { color: theme['c-font'] }]}>{title}</Text>
          ) : null}
          <ScrollView style={styles.content} keyboardShouldPersistTaps="always">
            {body}
          </ScrollView>
          {isMultiPage ? (
            <View style={styles.pageIndicator}>
              <Text style={[styles.pageText, { color: theme['c-font-label'] }]}>
                {`${page + 1} / ${total}`}
              </Text>
            </View>
          ) : null}
        </View>
        <View style={styles.btns}>
          <View style={styles.btnRow}>{resolvedButtons.map(renderButton)}</View>
        </View>
      </ModalContent>
    </Modal>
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
    maxHeight: 250,
  },
  title: {
    fontSize: 18,
    textAlign: 'center',
    marginBottom: 15,
    fontWeight: 'bold',
  },
  pageIndicator: {
    alignItems: 'center',
    marginTop: 10,
  },
  pageText: {
    fontSize: 12,
  },
  btns: {
    paddingBottom: 15,
    paddingLeft: 15,
    paddingRight: 15,
  },
  btnRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    marginTop: 10,
  },
  actionBtn: {
    flex: 1,
    minWidth: 80,
    paddingTop: 10,
    paddingBottom: 10,
    paddingLeft: 8,
    paddingRight: 8,
    alignItems: 'center',
    borderRadius: 4,
    marginHorizontal: 4,
  },
})
