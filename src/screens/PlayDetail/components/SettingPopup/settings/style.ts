import { createStyle } from '@/utils/tools'

export default createStyle({
  container: {
    paddingTop: 5,
    paddingLeft: 15,
    paddingRight: 15,
    paddingBottom: 15,
    alignItems: 'flex-start',
  },
  // 「跟随全局」开启时给不透明度 / 模糊度两个滑块加的状态：提示当前不生效
  inactive: {
    opacity: 0.45,
  },
  // title: {

  // },
  label: {
    width: 50,
    textAlign: 'center',
  },
  content: {
    flexGrow: 0,
    flexShrink: 1,
    flexDirection: 'row',
    flexWrap: 'nowrap',
    alignItems: 'center',
  },
  list: {
    flexGrow: 0,
    flexShrink: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingTop: 5,
  },
  // container 的横排变体：并排排列时由父级统一控制间距，去掉自身水平内边距避免叠加
  containerInline: {
    paddingLeft: 0,
    paddingRight: 0,
  },

  /* ==========================================================================
   * 以下仅供「参数调试」面板（SettingBgTune）使用。
   * 该面板的输入框非常多（7 层 × 若干字段），所以单独给一套紧凑的排版，
   * 复用上面那几个通用样式会挤在一起。
   * ======================================================================== */
  /** 面板说明文字 */
  desc: {
    fontSize: 11,
    lineHeight: 16,
    opacity: 0.7,
    marginTop: 2,
    marginBottom: 2,
  },
  /** 一行字段（自动换行，窄屏时折行而不是压缩输入框） */
  stopRow: {
    flexGrow: 0,
    flexShrink: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-end',
    paddingTop: 4,
  },
  /** 档位序号 */
  stopIndex: {
    fontSize: 11,
    width: 22,
    marginBottom: 6,
    opacity: 0.75,
  },
  /** 一个小节的标题 */
  sectionTitle: {
    fontSize: 12,
    fontWeight: 'bold',
    marginTop: 8,
    marginBottom: 2,
    opacity: 0.9,
  },
  /** 单个字段：上面是标签，下面是输入框 */
  field: {
    marginRight: 6,
    marginBottom: 4,
  },
  fieldLabel: {
    fontSize: 10,
    opacity: 0.65,
    marginBottom: 1,
  },
  fieldInput: {
    height: 28,
    borderRadius: 3,
    borderWidth: 1,
    paddingLeft: 4,
    paddingRight: 4,
    fontSize: 12,
  },
  colorRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  swatch: {
    width: 12,
    height: 12,
    borderRadius: 2,
    marginRight: 3,
  },
  colorInput: {
    flexGrow: 1,
    flexShrink: 1,
  },
  /** 底部两个按钮 */
  btnRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    paddingTop: 6,
  },
  btn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 4,
    borderWidth: 1,
    marginRight: 8,
  },
  btnText: {
    fontSize: 11,
  },
  hint: {
    fontSize: 10,
    lineHeight: 14,
    opacity: 0.6,
    marginTop: 6,
  },
  /**
   * 档位行末尾的「+」/「×」小方按钮。
   * 外层是 Pressable，间距得加在内层 View 上；`alignSelf` 让它和输入框底边对齐
   * （`stopRow` 是 `alignItems: 'flex-end'`，不给就会贴着行底）。
   */
  rowBtn: {
    width: 24,
    height: 28,
    borderRadius: 3,
    borderWidth: 1,
    marginRight: 6,
    marginBottom: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowBtnText: {
    fontSize: 14,
    lineHeight: 16,
  },
})
