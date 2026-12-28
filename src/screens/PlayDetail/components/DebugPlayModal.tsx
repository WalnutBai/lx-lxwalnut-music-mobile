import { localizeZhTw } from '@/lang/zhTw'
import { useState, forwardRef, useImperativeHandle } from 'react'
import { View, TextInput, Modal, TouchableOpacity, Keyboard } from 'react-native'
import { useTheme } from '@/store/theme/hook'
import Text from '@/components/common/Text'
import { setStop, setResource } from '@/plugins/player'
import playerState from '@/store/player/state'
import { toast } from '@/utils/tools'
import { createStyle } from '@/utils/tools'

export interface DebugPlayModalType {
  show: () => void
}

export default forwardRef<DebugPlayModalType>((_, ref) => {
  const theme = useTheme()
  const [visible, setVisible] = useState(false)
  const [url, setUrl] = useState('')

  useImperativeHandle(ref, () => ({
    show() {
      setVisible(true)
    },
  }))

  const handlePlay = async () => {
    Keyboard.dismiss()
    if (!url.trim()) {
      toast('请输入 URL')
      return
    }

    const musicInfo = playerState.playMusicInfo.musicInfo
    if (!musicInfo) {
      toast('没有当前播放歌曲信息')
      return
    }

    try {
      await setStop()
      setResource(musicInfo, url.trim(), 0)
      toast('正在播放测试 URL')
      setVisible(false)
    } catch (e: any) {
      toast('播放失败: ' + e.message)
    }
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={() => setVisible(false)}
    >
      <TouchableOpacity style={styles.overlay} activeOpacity={1} onPress={() => setVisible(false)}>
        <View
          style={[styles.dialog, { backgroundColor: theme['c-primary-background'] }]}
          onStartShouldSetResponder={() => true}
        >
          <Text size={16} bold>
            Debug 模式 - 直接播放 URL
          </Text>
          <TextInput
            style={[
              styles.input,
              {
                borderColor: theme['c-border'],
                color: theme['c-font'],
                backgroundColor: theme['c-primary-background-active'],
              },
            ]}
            placeholder={localizeZhTw('输入音频 URL...')}
            placeholderTextColor={theme['c-font-label']}
            value={url}
            onChangeText={setUrl}
            autoCapitalize="none"
            autoCorrect={false}
            multiline
            autoFocus
          />
          <View style={styles.btnRow}>
            <TouchableOpacity
              style={[styles.btn, { backgroundColor: theme['c-button-background'] }]}
              onPress={() => setVisible(false)}
            >
              <Text color={theme['c-button-font']}>取消</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.btn, { backgroundColor: theme['c-primary'] }]}
              onPress={handlePlay}
            >
              <Text color={theme['c-button-font']}>播放</Text>
            </TouchableOpacity>
          </View>
        </View>
      </TouchableOpacity>
    </Modal>
  )
})

const styles = createStyle({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  dialog: {
    width: '85%',
    borderRadius: 12,
    padding: 20,
  },
  input: {
    borderWidth: 1,
    borderRadius: 6,
    padding: 10,
    marginTop: 12,
    minHeight: 80,
    textAlignVertical: 'top',
  },
  btnRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginTop: 16,
    gap: 12,
  },
  btn: {
    paddingHorizontal: 20,
    paddingVertical: 8,
    borderRadius: 6,
  },
})
