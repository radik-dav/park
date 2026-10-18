/** Класс аннотации из справочника (backend `class_definitions`, issue #53) */
export interface ClassDefinition {
  /** Стабильный slug (`car`, `pedestrian`); неизменяем после создания */
  readonly id: string
  /** Отображаемое название */
  readonly label: string
  /** Цвет в формате #RRGGBB */
  readonly color: string
}
