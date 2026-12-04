import { colorKey, uniqueColors } from './inventoryColors'

/** Explicit color choices, never inferred from an arbitrary operator prompt. */
export function additionalPhotoColors(text: string, originalColor = ''): string[] {
  return uniqueColors(text.split(/[,;\n]/)).filter(color => !originalColor || colorKey(color) !== colorKey(originalColor))
}
