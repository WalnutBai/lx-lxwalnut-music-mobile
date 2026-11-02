interface BoardGroupSpec {
  title: string
  boardIds: string[]
}

const BOARD_GROUP_SPECS: Partial<Record<string, BoardGroupSpec[]>> = {
  tx: [
    { title: '巅峰榜', boardIds: ['62', '26', '27', '4', '67'] },
    { title: '地区榜', boardIds: ['5', '59', '61', '3', '16', '17'] },
    {
      title: '特色榜',
      boardIds: ['58', '57', '73', '72', '29', '64', '65', '36', '60', '63', '28', '52', '131'],
    },
  ],
  wy: [
    { title: '官方榜', boardIds: ['19723756', '3779629', '2884035', '3778678'] },
    {
      title: '曲风榜',
      boardIds: [
        '991319590',
        '71384707',
        '1978921795',
        '71385702',
        '10520166',
        '3001835560',
        '3001795926',
        '3001890046',
        '5059633707',
        '5059642708',
        '5059661515',
      ],
    },
    {
      title: '语种榜',
      boardIds: [
        '745956260',
        '2809513713',
        '2809577409',
        '5059644681',
        '6732051320',
        '6732014811',
        '7095271308',
      ],
    },
    {
      title: '全球榜',
      boardIds: ['180106', '60198', '3812895', '60131', '27135204', '6939992364'],
    },
    {
      title: '特色榜',
      boardIds: [
        '5453912201',
        '21845217',
        '3112516681',
        '5338990334',
        '6688069460',
        '6723173524',
        '6886768100',
        '7356827205',
        '7325478166',
        '7603212484',
        '7775163417',
        '7785123708',
        '7785066739',
        '7785091694',
      ],
    },
  ],
  kg: [
    { title: '官方榜', boardIds: ['8888', '6666', '37361'] },
    { title: '热歌榜', boardIds: ['52144', '52767', '23784', '49225', '49223', '49224'] },
    { title: '地区榜', boardIds: ['31308', '31313', '54848', '31310', '31311', '31312', '60170'] },
    { title: '曲风榜', boardIds: ['44412', '33160', '51341', '33162', '24971', '51340'] },
    {
      title: '全球榜',
      boardIds: ['4681', '25028', '4680', '38623', '4673', '46868', '42808', '42807', '36107'],
    },
    {
      title: '特色榜',
      boardIds: ['59703', '33165', '33166', '33163', '35811', '21101', '46910', '30972', '65234'],
    },
  ],
  kw: [
    { title: '官方榜', boardIds: ['93', '17', '16', '104', '187'] },
    { title: '场景榜', boardIds: ['279', '281', '255', '280', '282', '283', '264'] },
    { title: '语言榜', boardIds: ['182', '22', '184', '183'] },
    { title: '全球榜', boardIds: ['286', '12', '49', '180', '13', '164', '265', '14', '8'] },
    {
      title: '特色榜',
      boardIds: [
        '158',
        '292',
        '284',
        '290',
        '186',
        '278',
        '242',
        '204',
        '185',
        '26',
        '153',
        '64',
        '176',
        '106',
        '145',
      ],
    },
  ],
  mg: [
    { title: '官方榜', boardIds: ['27553319', '27186466', '27553408', '75959118'] },
    { title: '地区榜', boardIds: ['23189800', '23189399'] },
    { title: '特色榜', boardIds: ['76557036', '76557745', '83176390'] },
  ],
}

interface BoardLike {
  bangid: string
}

interface BoardGroup<T extends BoardLike> {
  title: string
  list: T[]
}

export const buildBoardGroups = <T extends BoardLike>(
  source: string,
  boards: T[]
): BoardGroup<T>[] => {
  const specs = BOARD_GROUP_SPECS[source]
  if (!specs) return boards.length ? [{ title: '热门榜单', list: boards }] : []

  const byId = new Map<string, T>()
  for (const board of boards) byId.set(String(board.bangid), board)

  const assigned = new Set<string>()
  const groups: BoardGroup<T>[] = []
  for (const spec of specs) {
    const list: T[] = []
    for (const id of spec.boardIds) {
      const board = byId.get(id)
      if (!board) continue
      list.push(board)
      assigned.add(id)
    }
    if (list.length) groups.push({ title: spec.title, list })
  }

  const rest = boards.filter((board) => !assigned.has(String(board.bangid)))
  if (rest.length) groups.push({ title: '更多榜单', list: rest })
  return groups
}
