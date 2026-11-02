import { memo, useContext } from 'react'
import Section, { SectionFlatContext } from '../components/Section'
import { useI18n } from '@/lang/i18n'
import Theme from './Theme/Theme'
import IsAutoTheme from './Theme/IsAutoTheme'
import IsDarkTheme from './Theme/IsDarkTheme'
import IsDynamicBg from './Theme/IsDynamicBg'
import IsDynamicBgGlobal from './Theme/IsDynamicBgGlobal'
import PlayDetailBgStyle from './Theme/PlayDetailBgStyle'
import IsThemeGradientBg from './Theme/IsThemeGradientBg'
import IsLandscapeStretch from './Theme/IsLandscapeStretch'
import IsFontShadow from './Theme/IsFontShadow'
import CustomBg from './Theme/CustomBg'
import BottomPlayerOpacity from './Theme/BottomPlayerOpacity'
import BottomPlayerRadius from './Theme/BottomPlayerRadius'
import HideNavigationBar from './Basic/HideNavigationBar'

/*
  2026-11-02：本组件现在**只包含主题设置**，供侧栏「主题管理」独立页使用。
  ⚠️ 桌面歌词（`LyricDesktop`）已从这里拆出去，回到设置首页自己的分组里
  （用户明确：「我只是把主题设置单独拉出来，并不是说把歌词也带出来」）。
  别再把它加回这里。
*/
export default memo(() => {
  const t = useI18n()
  /*
    2026-11-03 用户：「把『主题设置』这个标题删了」。
    主题管理独立页已经有自己的顶栏（「主题管理」），这里再来一条带主色竖条的
    “主题设置”是重复标题 —— 平铺模式（`SectionFlatContext`）下直接不渲染标题；
    设置页里这个分组仍需要标题，行为不变。
  */
  const isFlatPage = useContext(SectionFlatContext)

  return (
    /*
      2026-11-03 用户：「把主题设置的展开和折叠功能直接删除，直接平铺」。
      不传 `sectionId` → `Section` 的 `collapsible` 为 false：标题右侧不再有箭头、
      点击标题不响应、内容永远展开。
    */
    <Section title={t('setting_theme')} showTitle={!isFlatPage}>
      <Theme />
      <HideNavigationBar />
      <IsDarkTheme />
      <IsThemeGradientBg />
      <IsFontShadow />
      <IsLandscapeStretch />
      <IsDynamicBg />
      <PlayDetailBgStyle />
      <IsDynamicBgGlobal />
      <IsAutoTheme />
      <CustomBg />
      <BottomPlayerOpacity />
      <BottomPlayerRadius />
    </Section>
  )
})
