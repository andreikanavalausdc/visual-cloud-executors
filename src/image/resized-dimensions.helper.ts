// Round the constrained side's ratio once. All products fit safely within
// integer precision for the 20 MP input and 20,000,000 px parameter bounds.
export function resizedDimensions(
  input: { width: number; height: number },
  bounds: { max_width: number; max_height: number },
): { width: number; height: number } {
  const { width, height } = input;
  const maxWidth = Math.min(width, bounds.max_width);
  const maxHeight = Math.min(height, bounds.max_height);
  if (maxWidth * height <= maxHeight * width) {
    return { width: maxWidth, height: Math.max(1, Math.round((height * maxWidth) / width)) };
  }
  return { width: Math.max(1, Math.round((width * maxHeight) / height)), height: maxHeight };
}
