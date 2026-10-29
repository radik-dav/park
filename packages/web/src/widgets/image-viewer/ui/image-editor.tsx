import { useCallback, type ReactElement } from 'react'

import type { ImageSceneData } from '@/entities/scene'
import { useAnnotationClassesStore } from '@/features/annotation-classes'

import { drawImageAnnotations } from '../lib/draw-image-annotations'
import type { ImageTransform } from '../lib/image-transform'
import { useImageAnnotationStore } from '../model/use-image-annotation-store'
import { ImageEditorToolbar } from './image-editor-toolbar'
import { ImageViewer } from './image-viewer'

export interface ImageEditorProps {
  readonly scene: ImageSceneData
  readonly fileName: string
}

export function ImageEditor({ scene, fileName }: ImageEditorProps): ReactElement {
  const classes = useAnnotationClassesStore((state) => state.classes)
  const tool = useImageAnnotationStore((state) => state.tool)
  const activeClassId = useImageAnnotationStore((state) => state.activeClassId)
  const revision = useImageAnnotationStore((state) => state.revision)
  const setTool = useImageAnnotationStore((state) => state.setTool)

  const renderOverlay = useCallback(
    (context: CanvasRenderingContext2D, transform: ImageTransform): void => {
      const state = useImageAnnotationStore.getState()
      drawImageAnnotations(context, {
        objects: state.objects,
        draft: state.draft,
        selectedId: state.selectedId,
        classes,
        transform,
      })
    },
    [classes]
  )

  return (
    <div className="relative h-full min-h-[320px] w-full">
      <ImageViewer
        scene={scene}
        fileName={fileName}
        renderOverlay={renderOverlay}
        overlayRevision={revision}
      />
      <ImageEditorToolbar
        tool={tool}
        canCreate={activeClassId !== null && classes.some((item) => item.id === activeClassId)}
        onToolChange={setTool}
      />
    </div>
  )
}
