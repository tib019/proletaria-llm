import { memo } from "react";
import type { UiItem } from "../state";
import { Icon } from "./Icon";
import { Markdown } from "./Markdown";
import { ToolStep } from "./ToolStep";

const imageUrl = (id: string) => `/api/image?id=${encodeURIComponent(id)}`;

/** Einträge ändern sich nur am Ende; memo hält lange Verläufe beim Mitschreiben flüssig. */
export const Entry = memo(function Entry({ item, cwd }: { item: UiItem; cwd: string }) {
  switch (item.kind) {
    case "user": return (
      <div className="user">
        {item.images && <div className="images">{item.images.map((image, i) => (
          <a key={i} href={imageUrl(image.id)} target="_blank" rel="noopener"><img src={imageUrl(image.id)} alt={image.name} width={image.width} height={image.height} /></a>
        ))}</div>}
        {item.text && <div>{item.text}</div>}
      </div>
    );
    case "assistant": return <Markdown text={item.text} />;
    case "thinking": return <details className="thinking"><summary><span>Gedanken</span><Icon name="chevron" className="chevron" /></summary><p>{item.text}</p></details>;
    case "notice": return <p className={`notice ${item.level}`} role={item.level === "error" ? "alert" : undefined}>{item.text}</p>;
    case "tool": return <ToolStep item={item} cwd={cwd} />;
  }
});
