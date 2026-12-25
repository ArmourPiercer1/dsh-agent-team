import { defineTool } from '@deepseek-ai/dsh-tools'

export const name = 'external-fs-write-tool-fixture'
export const inject = ['tools', 'fs']

export function apply(ctx) {
  const fs = ctx.fs
  ctx.tools.register(defineTool({
    name: 'external_write',
    description: 'Write a file through the Agent scoped filesystem',
    parameters: {
      file_path: { type: 'string', required: true, description: 'Path to write' },
      content: { type: 'string', required: true, description: 'Content' },
    },
    output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
    execute: async (args, exec) => {
      const target = await fs.resolve(args.file_path, { cwd: exec.agent.session.header.cwd, signal: exec.signal })
      await fs.writeText(target, args.content)
      return 'written'
    },
  }))
}
