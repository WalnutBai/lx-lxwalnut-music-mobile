import { memo, useState } from 'react'
import { Image, View, TouchableOpacity } from 'react-native'

import Section from '../components/Section'

import { createStyle, openUrl } from '@/utils/tools'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import Text from '@/components/common/Text'

export default memo(() => {
  const theme = useTheme()
  const t = useI18n()
  const [isSponsorVisible, setIsSponsorVisible] = useState(false)
  const [sponsorWidth, setSponsorWidth] = useState(0)
  const openHomePage = () => {
    void openUrl('https://github.com/WalnutBai/lx-lxwalnut-music-mobile#readme') 
  }

  const textLinkStyle = {
    ...styles.text,
    textDecorationLine: 'underline',
    color: theme['c-primary-font'],
  } as const

  return (
    <Section title={t('setting_about')} sectionId="setting_about">
      <View style={styles.part}>
        <Text style={styles.text}>
          本软件 <Text style={styles.boldText}>LX-X Music 完全免费</Text>。
        </Text>
      </View>
      <View style={styles.part}>
        <Text style={styles.boldText}>官方项目地址：</Text>
        <TouchableOpacity onPress={openHomePage}>
          <Text style={textLinkStyle}>https://github.com/WalnutBai/lx-lxwalnut-music-mobile</Text>
        </TouchableOpacity>
      </View>
      <View
        style={styles.sponsor}
        onLayout={({ nativeEvent }) => setSponsorWidth(nativeEvent.layout.width)}
      >
        <Text style={styles.sponsorText}>
          如果 LX-X Music 对你有所帮助，欢迎通过赞助支持项目的持续开发与维护。
        </Text>
        <Text style={styles.sponsorText}>感谢每一位支持 LX-X Music 的用户。</Text>
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={() => setIsSponsorVisible((visible) => !visible)}
          accessibilityRole="button"
          accessibilityLabel={isSponsorVisible ? '隐藏赞助项目图片' : '展开赞助项目图片'}
          accessibilityState={{ expanded: isSponsorVisible }}
        >
          <Text style={styles.sponsorTitle}>赞助项目</Text>
        </TouchableOpacity>
        {isSponsorVisible && sponsorWidth > 0 ? (
          <Image
            source={require('@/resources/images/sponsor-code.png')}
            style={{
              width: Math.min(sponsorWidth, 240),
              height: Math.min(sponsorWidth, 240),
              marginTop: 4,
            }}
            resizeMode="contain"
            accessibilityLabel="LX-X Music 赞助码"
          />
        ) : null}
      </View>
      <View style={styles.noticeHeading}>
        <Text style={styles.noticeTitle}>注意事项</Text>
      </View>
      <View style={styles.part}>
        <Text style={styles.text}>
          本项目目前<Text style={styles.boldText}>仅在 GitHub 以及内部测试群聊</Text>
          进行相关的开发、测试与信息交流，
          <Text style={styles.boldText}>
            未在其他任何频道、群组、公众号、网站或平台进行官方推广、宣传或发布
          </Text>
          。
        </Text>
      </View>
      <View style={styles.part}>
        <Text style={styles.text}>
          同时，本项目<Text style={styles.boldText}>不存在任何付费功能</Text>
          ，也不会通过付费、充值、会员等方式限制软件功能。
          <Text style={styles.boldText}>
            更不会拿一些随处可见、毫无新意的东西包装成所谓的“高级功能”进行收费或圈钱。
          </Text>
        </Text>
      </View>
    </Section>
  )
})

const styles = createStyle({
  part: {
    marginLeft: 15,
    marginRight: 15,
    marginBottom: 10,
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  sponsor: {
    marginLeft: 15,
    marginRight: 15,
    marginTop: 2,
    marginBottom: 0,
    alignSelf: 'stretch',
  },
  noticeHeading: {
    marginLeft: 15,
    marginRight: 15,
    marginTop: 10,
    marginBottom: 0,
    alignSelf: 'stretch',
  },
  sponsorTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    textAlign: 'left',
    textDecorationLine: 'underline',
  },
  noticeTitle: {
    fontSize: 14,
    fontWeight: 'bold',
    textAlign: 'left',
  },
  sponsorText: {
    marginTop: 6,
    fontSize: 14,
    textAlign: 'left',
  },
  text: {
    fontSize: 14,
    textAlignVertical: 'bottom',
  },
  boldText: {
    fontSize: 14,
    fontWeight: 'bold',
    textAlignVertical: 'bottom',
  },
})
