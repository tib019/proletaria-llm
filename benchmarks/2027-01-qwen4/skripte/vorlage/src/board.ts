export type Status = "offen" | "arbeit" | "fertig";
export interface Card { id: number; title: string; status: Status; tags: string[]; blockedBy: number[] }

/** Ein Aufgabenbrett im Speicher. Nach außen gehen nur Kopien. */
export class Board {
  private cards: Card[] = [];
  private nextId = 1;

  add(title: string, tags: string[] = []): Card {
    if (!title.trim()) throw new Error("Titel fehlt.");
    const card: Card = { id: this.nextId++, title: title.trim(), status: "offen", tags: [...tags], blockedBy: [] };
    this.cards.push(card);
    return structuredClone(card);
  }
  list(): Card[] { return structuredClone(this.cards); }
  get(id: number): Card { return structuredClone(this.find(id)); }
  move(id: number, status: Status): void { this.find(id).status = status; }
  remove(id: number): void { this.cards.splice(this.cards.indexOf(this.find(id)), 1); }

  private find(id: number): Card {
    const card = this.cards.find((c) => c.id === id);
    if (!card) throw new Error(`Karte ${id} gibt es nicht.`);
    return card;
  }
}
