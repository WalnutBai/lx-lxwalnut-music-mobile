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
})
