import { Fragment, type ReactNode } from "react";
import { marked, type Token, type Tokens } from "marked";

/** Baut React-Elemente statt HTML: Was das Modell an HTML schreibt, erscheint als Text und wird nie ausgeführt. */
export function Markdown({ text }: { text: string }) {
  return <div className="md">{blocks(marked.lexer(text))}</div>;
}

const plain = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");

function blocks(tokens: Token[] = []): ReactNode[] {
  return tokens.map((token, i) => <Fragment key={i}>{render(token)}</Fragment>);
}

function render(token: Token): ReactNode {
  const children = () => blocks((token as { tokens?: Token[] }).tokens);
  switch (token.type) {
    case "space": case "def": return null;
    case "paragraph": return <p>{children()}</p>;
    case "heading": return <h3>{children()}</h3>;
    case "strong": return <strong>{children()}</strong>;
    case "em": return <em>{children()}</em>;
    case "del": return <del>{children()}</del>;
    case "br": return <br />;
    case "hr": return <hr />;
    case "blockquote": return <blockquote>{children()}</blockquote>;
    case "codespan": return <code>{plain((token as Tokens.Codespan).text)}</code>;
    case "code": return <pre><code>{(token as Tokens.Code).text}</code></pre>;
    case "link": {
      const { href } = token as Tokens.Link;
      return /^https?:\/\//i.test(href) ? <a href={href} target="_blank" rel="noreferrer">{children()}</a> : <>{children()}</>;
    }
    case "list": {
      const list = token as Tokens.List;
      const items = list.items.map((item, i) => <li key={i}>{blocks(item.tokens)}</li>);
      return list.ordered ? <ol start={Number(list.start) || 1}>{items}</ol> : <ul>{items}</ul>;
    }
    case "table": {
      const table = token as Tokens.Table;
      return (
        <table>
          <thead><tr>{table.header.map((cell, i) => <th key={i}>{blocks(cell.tokens)}</th>)}</tr></thead>
          <tbody>{table.rows.map((row, r) => <tr key={r}>{row.map((cell, c) => <td key={c}>{blocks(cell.tokens)}</td>)}</tr>)}</tbody>
        </table>
      );
    }
    case "text": return (token as Tokens.Text).tokens ? children() : plain((token as Tokens.Text).text);
    default: return plain("text" in token ? String(token.text) : token.raw);
  }
}
