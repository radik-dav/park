import { buildApiUrl } from '@/shared/api'

import type { ClassDefinition } from '@/entities/annotation-class'

async function extractErrorMessage(response: Response, fallback: string): Promise<string> {
  try {
    const body = (await response.json()) as { error?: unknown }
    if (typeof body.error === 'string' && body.error !== '') {
      return body.error
    }
  } catch {
    // Тело не JSON — отдаём fallback.
  }
  return fallback
}

export async function fetchClasses(): Promise<ClassDefinition[]> {
  const response = await fetch(buildApiUrl('/api/classes'))

  if (!response.ok) {
    throw new Error('Не удалось загрузить список классов')
  }

  return (await response.json()) as ClassDefinition[]
}

export async function createClassRequest(input: {
  label: string
  color: string
  id?: string
}): Promise<ClassDefinition> {
  const response = await fetch(buildApiUrl('/api/classes'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })

  if (!response.ok) {
    throw new Error(await extractErrorMessage(response, 'Не удалось создать класс'))
  }

  return (await response.json()) as ClassDefinition
}

export async function updateClassRequest(
  id: string,
  input: { label: string; color: string }
): Promise<ClassDefinition> {
  const response = await fetch(buildApiUrl(`/api/classes/${id}`), {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })

  if (!response.ok) {
    throw new Error(await extractErrorMessage(response, 'Не удалось обновить класс'))
  }

  return (await response.json()) as ClassDefinition
}

export async function deleteClassRequest(id: string): Promise<void> {
  const response = await fetch(buildApiUrl(`/api/classes/${id}`), {
    method: 'DELETE',
  })

  if (!response.ok) {
    throw new Error(await extractErrorMessage(response, 'Не удалось удалить класс'))
  }
}
