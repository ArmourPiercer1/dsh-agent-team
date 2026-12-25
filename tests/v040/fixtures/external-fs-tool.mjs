import { defineTool } from '@deepseek-ai/dsh-tools'

export const name = 'external-fs-tool-fixture'
export const inject = ['tools', 'fs']

// A plugin-provided tool that deliberately uses the Agent-scoped fs service.
// When Team mounts it into a member scope, that service is the Team-managed one.
export function apply(ctx) {
  const fs = ctx.fs
  ctx.tools.register(defineTool({
    name: 'external_read',
    description: 'Read a file through the Agent scoped filesystem',
    parameters: { file_path: { type: 'string', required: true, description: 'Path to read' } },
    output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
    execute: async (args, exec) => {
      const result = await fs.readRegular(args.file_path, { cwd: exec.agent.session.header.cwd })
      return JSON.stringify({ content: result.content })
    },
  }))
}
