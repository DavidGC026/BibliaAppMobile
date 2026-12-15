import type { RibbonTab } from '../ribbonTypes'

export const reviewTab: RibbonTab = {
  id: 'revisar',
  label: 'Revisar',
  icon: 'search',
  groups: () => [
    {
      label: 'Documento',
      items: [
        {
          label: 'Buscar',
          hint: 'Buscar y reemplazar',
          icon: 'search',
          wide: true,
          run: ({ tools }) => tools('search'),
        },
        {
          label: 'Índice',
          icon: 'list',
          wide: true,
          run: ({ tools }) => tools('outline'),
        },
        {
          label: 'Concentración',
          icon: 'focus',
          wide: true,
          run: ({ tools }) => tools('focus'),
        },
      ],
    },
  ],
}
