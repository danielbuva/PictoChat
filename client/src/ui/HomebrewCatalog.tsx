import { homebrewGames } from "../library/homebrew";
import "./HomebrewCatalog.css";

export default function HomebrewCatalog() {
  return (
    <section className="homebrew-catalog" aria-labelledby="homebrew-title">
      <details>
        <summary id="homebrew-title">Free homebrew</summary>
        <p className="games-note">
          Download from the author’s site in a new tab. Unpack archives, then choose <strong>Import game…</strong> to add the game file.
          Some titles need a compatible handheld setup for extra files.
        </p>
        <ul className="homebrew-list" role="list">
          {homebrewGames.map(({ title, author, description, license, url, note, companion }) => (
            <li key={title}>
              <h3>{title}</h3>
              <p className="games-note">{author}</p>
              <p>{description}</p>
              <p className="games-note">{license}</p>
              {note && <p className="games-note">{note}</p>}
              <div className="homebrew-links">
                <a href={url} target="_blank" rel="noopener noreferrer"
                  aria-label={`Get it: ${title} (opens in a new tab)`}>Get it</a>
                {companion && <a href={companion.url} target="_blank" rel="noopener noreferrer"
                  aria-label={`Get ${companion.title} (opens in a new tab)`}>Get {companion.title}</a>}
              </div>
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}
