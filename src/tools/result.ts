import { AppError } from '../errors/app-error.js';

export async function toolResult(
  operation: () => Record<string, unknown> | Promise<Record<string, unknown>>,
) {
  try {
    const data = await operation();
    return {
      structuredContent: data,
      content: [{ type: 'text' as const, text: JSON.stringify(data) }],
    };
  } catch (error) {
    const text =
      error instanceof AppError
        ? error.message
        : 'The tool failed unexpectedly.';
    return { isError: true, content: [{ type: 'text' as const, text }] };
  }
}
