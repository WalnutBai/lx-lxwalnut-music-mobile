import { forwardRef, useImperativeHandle, useRef } from 'react'
import { View } from 'react-native'
import Text from '@/components/common/Text'
import LogConfirmAlert, { type LogConfirmAlertType } from '@/components/common/LogConfirmAlert'
import { styles } from './styles'

export interface FaqModalHandle {
  setVisible: (visible: boolean) => void
}

const FaqModal = forwardRef<FaqModalHandle>((_props, ref) => {
  const modalRef = useRef<LogConfirmAlertType>(null)

  useImperativeHandle(ref, () => ({
    setVisible: (visible: boolean) => modalRef.current?.setVisible(visible),
  }))

  return (
    <LogConfirmAlert
      ref={modalRef}
      cancelText="关闭"
      showConfirm={false}
    >
      <View style={styles.logContent} onStartShouldSetResponder={() => true}>
        <Text style={{ fontSize: 14, lineHeight: 22, marginBottom: 12 }}>
          本功能在开发阶段经过大量测试，准确率高达90%+
        </Text>
        <Text style={{ fontSize: 14, lineHeight: 22, fontWeight: '600', marginBottom: 8 }}>
          常见问题：
        </Text>
        <Text style={{ fontSize: 14, lineHeight: 22, marginBottom: 12 }}>
          为什么音源元数据标注支持母带级音质，但实际仅能获取FLAC甚至更低规格音频
        </Text>
        <Text style={{ fontSize: 14, lineHeight: 22, fontWeight: '600', marginBottom: 8 }}>
          最终测试结果受多重客观因素约束，具体如下：
        </Text>
        <Text style={{ fontSize: 14, lineHeight: 22, marginBottom: 8 }}>
          1. 音源服务稳定性不足（普遍现象）：多数音源底层集成多套请求接口、多组鉴权账号池，不同接口/账号的会员、资源下发权限存在差异；音源服务端随机调度链路，客户端无法控制本次请求使用的接口与账号，因此同一音源短时间内两次测试，返回的最高可用音质存在明显波动。
        </Text>
        <Text style={{ fontSize: 14, lineHeight: 22, marginBottom: 8 }}>
          2. 目标歌曲版权库未开放对应高音质资源权限，不支持该档位音频分发。
        </Text>
        <Text style={{ fontSize: 14, lineHeight: 22, marginBottom: 8 }}>
          3. 音源接口BUG：部分音源存在资源档位错配Bug，典型表现为请求master臻品母带返回atmos杜比全景声资源，请求atmos档位却下发flac无损音频，规格标识与实际音频文件不匹配。
        </Text>
        <Text style={{ fontSize: 14, lineHeight: 22, marginBottom: 8 }}>
          4. 时效问题：今日上午、当前其他设备均可正常获取 master 母带资源，仅当前使用设备、在当前时段无法拉取高音质音频；该场景成因多为音频播放临时 URL 失效、临时鉴权权限受限导致测试失败
        </Text>
        <Text style={{ fontSize: 14, lineHeight: 22, marginTop: 12, fontWeight: '600' }}>
          解决方式：进入软件设置 - 其他设置页面，清除本地缓存后重新执行音质测试。
        </Text>
      </View>
    </LogConfirmAlert>
  )
})

FaqModal.displayName = 'FaqModal'

export default FaqModal
