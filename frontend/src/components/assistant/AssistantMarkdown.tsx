import Markdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'

// Compact styles sized for the chat bubble. Raw HTML in the text is never rendered:
// there is no rehype-raw, so react-markdown drops it. Images are never loaded either: a
// file can tell the model to write one, and its URL would carry data out with no click.
const components: Components = {
  img: ({ alt }) => (alt ? <span>{alt}</span> : null),
  p: ({ node: _node, ...props }) => <p className="my-1.5 first:mt-0 last:mb-0" {...props} />,
  h1: ({ node: _node, ...props }) => <h3 className="mt-3 mb-1 text-base font-semibold first:mt-0" {...props} />,
  h2: ({ node: _node, ...props }) => <h3 className="mt-3 mb-1 text-base font-semibold first:mt-0" {...props} />,
  h3: ({ node: _node, ...props }) => <h4 className="mt-2 mb-1 font-semibold first:mt-0" {...props} />,
  h4: ({ node: _node, ...props }) => <h5 className="mt-2 mb-1 font-semibold first:mt-0" {...props} />,
  h5: ({ node: _node, ...props }) => <h6 className="mt-2 mb-1 font-semibold first:mt-0" {...props} />,
  h6: ({ node: _node, ...props }) => <h6 className="mt-2 mb-1 font-semibold first:mt-0" {...props} />,
  strong: ({ node: _node, ...props }) => <strong className="font-semibold" {...props} />,
  ul: ({ node: _node, ...props }) => <ul className="my-1.5 list-disc space-y-0.5 pl-5 first:mt-0 last:mb-0 [&_ul]:my-0.5" {...props} />,
  ol: ({ node: _node, ...props }) => <ol className="my-1.5 list-decimal space-y-0.5 pl-5 first:mt-0 last:mb-0 [&_ol]:my-0.5" {...props} />,
  a: ({ node: _node, ...props }) => (
    <a className="font-medium text-sky-700 underline hover:text-sky-900" target="_blank" rel="noopener noreferrer" {...props} />
  ),
  code: ({ node: _node, ...props }) => <code className="rounded bg-slate-200 px-1 py-0.5 font-mono text-[0.85em]" {...props} />,
  pre: ({ node: _node, ...props }) => (
    <pre
      className="my-1.5 overflow-x-auto rounded-md bg-slate-800 p-2 font-mono text-xs text-slate-100 first:mt-0 last:mb-0 [&_code]:bg-transparent [&_code]:p-0 [&_code]:text-inherit"
      {...props}
    />
  ),
  blockquote: ({ node: _node, ...props }) => <blockquote className="my-1.5 border-l-2 border-slate-300 pl-2 text-slate-700" {...props} />,
  table: ({ node: _node, ...props }) => (
    <div className="my-1.5 overflow-x-auto first:mt-0 last:mb-0">
      <table className="w-full border-collapse text-xs" {...props} />
    </div>
  ),
  th: ({ node: _node, ...props }) => <th className="border border-slate-300 bg-slate-200 px-1.5 py-1 text-left font-semibold" {...props} />,
  td: ({ node: _node, ...props }) => <td className="border border-slate-300 px-1.5 py-1 align-top" {...props} />,
  hr: () => <hr className="my-2 border-slate-300" />,
}

/** An assistant reply rendered as GitHub-flavoured markdown, safe for partial (streaming) text. */
export function AssistantMarkdown({ text }: { text: string }) {
  return (
    <Markdown remarkPlugins={[remarkGfm]} components={components} skipHtml>
      {text}
    </Markdown>
  )
}
