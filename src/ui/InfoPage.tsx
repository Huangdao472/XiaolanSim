import type {
  ChangelogRelease,
  ContentSection,
  CreditGroup,
} from "../content/siteContent";
import styles from "./InfoPage.module.css";

type InfoPageProps =
  | { kind: "privacy"; updatedAt: string; intro: string; sections: ContentSection[] }
  | { kind: "credits"; groups: CreditGroup[]; footnote?: string }
  | { kind: "changelog"; releases: ChangelogRelease[] };

export function InfoPage(props: InfoPageProps) {
  return (
    <div className={styles.content}>
      {props.kind === "privacy" ? (
        <>
          <p className={styles.updated}>更新日期：{props.updatedAt}</p>
          <p className={styles.intro}>{props.intro}</p>
          <div className={styles.sections}>
            {props.sections.map((section) => (
              <section key={section.heading}>
                <h3>{section.heading}</h3>
                {section.paragraphs.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
              </section>
            ))}
          </div>
        </>
      ) : props.kind === "credits" ? (
        <>
          <p className={styles.intro}>
            感谢所有给予灵感、支持、陪伴与试玩反馈的伙伴。
          </p>
          <div className={styles.creditGroups}>
            {props.groups.map((group) => (
              <section key={group.heading}>
                <h3>{group.heading}</h3>
                <div className={styles.creditList}>
                  {group.entries.map((entry) => (
                    <article key={`${group.heading}-${entry.name}`}>
                      <div>
                        <span className={styles.creditIdentity}>
                          {entry.logo ? (
                            <img
                              src={`${import.meta.env.BASE_URL}${entry.logo}`}
                              alt={`${entry.name} Logo`}
                              className={styles.creditLogo}
                            />
                          ) : null}
                          <strong>{entry.name}</strong>
                        </span>
                        <span className={styles.creditRole}>{entry.role}</span>
                      </div>
                      {entry.note ? <p>{entry.note}</p> : null}
                      {entry.href ? (
                        <a href={entry.href} target="_blank" rel="noreferrer">
                          访问链接 ↗
                        </a>
                      ) : null}
                    </article>
                  ))}
                </div>
              </section>
            ))}
          </div>
          {props.footnote ? <p className={styles.creditFootnote}>{props.footnote}</p> : null}
        </>
      ) : (
        <>
          <p className={styles.intro}>查看《小蓝调度员》各版本的新功能与体验改进。</p>
          <div className={styles.releaseList}>
            {props.releases.map((release, idx) => (
              <article
                key={release.version}
                className={idx === 0 ? styles.latestRelease : undefined}
              >
                <header>
                  <strong>
                    v{release.version}
                    {idx === 0 && <em className={styles.latestBadge}>当前</em>}
                  </strong>
                  <time dateTime={release.date}>{release.date}</time>
                </header>
                <h3>{release.title}</h3>
                <p>{release.summary}</p>
                <ul>
                  {release.changes.map((change) => <li key={change}>{change}</li>)}
                </ul>
              </article>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
