import { createStyle } from '@/utils/tools'

export default createStyle({
  container: {
    paddingTop: 5,
    paddingLeft: 15,
    paddingRight: 15,
    paddingBottom: 15,
    alignItems: 'flex-start',
  },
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
  containerInline: {
    paddingLeft: 0,
    paddingRight: 0,
  },

  desc: {
    fontSize: 11,
    lineHeight: 16,
    opacity: 0.7,
    marginTop: 2,
    marginBottom: 2,
  },
  stopRow: {
    flexGrow: 0,
    flexShrink: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-end',
    paddingTop: 4,
  },
  stopIndex: {
    fontSize: 11,
    width: 22,
    marginBottom: 6,
    opacity: 0.75,
  },
  sectionTitle: {
    fontSize: 12,
    fontWeight: 'bold',
    marginTop: 8,
    marginBottom: 2,
    opacity: 0.9,
  },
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
