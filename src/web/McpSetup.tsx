import { useState } from 'react';
import { usePublicBase } from './components';
import { useI18n } from './i18n';

/** The placeholder has the same start as a real token, see createApiToken in store.ts. */
const PLACEHOLDER = 'bw_…';

export function CopyButton({ text }: { text: string }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState('');
  return (
    <button className="btn" type="button" onClick={() => void navigator.clipboard?.writeText(text).then(() => setCopied(text))}>
      {copied === text ? t('account.copied') : t('account.copy')}
    </button>
  );
}

/** Ready-made setup for the common AI apps. Without a token it shows a placeholder. */
export function McpSetup({ token = PLACEHOLDER }: { token?: string }) {
  const { t } = useI18n();
  const url = `${usePublicBase()}/mcp`;
  const auth = `Bearer ${token}`;
  const json = (data: unknown) => JSON.stringify(data, null, 2);
  const apps = [
    {
      name: 'Claude Code',
      hint: t('mcp.terminal'),
      code: `claude mcp add --scope user --transport http blitzwit ${url} --header "Authorization: ${auth}"`,
    },
    {
      // Both read the same file.
      name: 'ChatGPT Desktop / Codex',
      hint: t('mcp.file', { file: '~/.codex/config.toml' }),
      code: `[mcp_servers.blitzwit]\nurl = "${url}"\nhttp_headers = { Authorization = "${auth}" }`,
    },
    {
      name: 'VS Code',
      hint: t('mcp.file', { file: '.vscode/mcp.json' }),
      code: json({ servers: { blitzwit: { type: 'http', url, headers: { Authorization: auth } } } }),
    },
    {
      name: 'Cursor',
      hint: t('mcp.file', { file: '~/.cursor/mcp.json' }),
      code: json({ mcpServers: { blitzwit: { url, headers: { Authorization: auth } } } }),
    },
    {
      name: t('mcp.other'),
      hint: t('mcp.otherHint'),
      code: json({ mcpServers: { blitzwit: { type: 'http', url, headers: { Authorization: auth } } } }),
    },
  ];
  const [at, setAt] = useState(0);
  const app = apps[at];
  return (
    <div className="mcp-setup">
      <div className="help-steps" role="tablist">
        {apps.map((a, i) => (
          <button key={a.name} type="button" role="tab" aria-selected={i === at} className={i === at ? 'active' : ''} onClick={() => setAt(i)}>
            {a.name}
          </button>
        ))}
      </div>
      <div className="row space mcp-hint">
        <span>{app.hint}</span>
        <CopyButton text={app.code} />
      </div>
      <pre className="code-block">{app.code}</pre>
    </div>
  );
}
