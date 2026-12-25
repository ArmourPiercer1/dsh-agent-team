import { defineTool } from '@deepseek-ai/dsh-tools'

export const name = 'external-web-tool-fixture'
export const inject = ['tools', 'web']

export function apply(ctx) {
  const web = ctx.web
  ctx.tools.register(defineTool({
    name: 'external_web',
    description: 'Use the Agent scoped web service',
    parameters: { query: { type: 'string', required: true, description: 'Query' } },
    output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
    execute: async (args, exec) => {
      const result = await web.search({ query: args.query }, exec.signal)
      return JSON.stringify(result)
    },
  }))
}
