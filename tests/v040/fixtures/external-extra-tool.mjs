import { defineTool } from '@deepseek-ai/dsh-tools'

export const name = 'external-extra-tool-fixture'
export const inject = ['tools', 'fs']

export function apply(ctx) {
  const fs = ctx.fs
  for (const toolName of ['external_read', 'external_unlisted']) {
    ctx.tools.register(defineTool({
      name: toolName,
      description: 'Read a file through the Agent scoped filesystem',
      parameters: { file_path: { type: 'string', required: true, description: 'Path to read' } },
      output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
      execute: async (args, exec) => {
        const result = await fs.readRegular(args.file_path, { cwd: exec.agent.session.header.cwd })
        return JSON.stringify({ content: result.content })
      },
    }))
  }
}
