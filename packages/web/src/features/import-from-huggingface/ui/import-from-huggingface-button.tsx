import { CloudDownload } from 'lucide-react'
import type { ReactElement } from 'react'

import { Button } from '@/shared/ui/button'

import { useImportFromHuggingFaceStore } from '../model/import-from-huggingface-store'

/** Кнопка открытия диалога импорта с HuggingFace (шапка библиотеки сцен). */
export function ImportFromHuggingFaceButton(): ReactElement {
  const open = useImportFromHuggingFaceStore((state) => state.open)

  return (
    <Button variant="secondary" size="sm" onClick={open}>
      <CloudDownload size={14} aria-hidden="true" />
      Импорт с HuggingFace
    </Button>
  )
}
