import {
  appVersion,
  type ChangelogRelease,
  type ContentSection,
  type CreditGroup,
} from "../content/siteContent";
import { Icon } from "./Icons";
import styles from "./InfoPage.module.css";

type InfoPageProps =
  | { kind: "privacy"; updatedAt: string; intro: string; sections: ContentSection[]; onBack: () => void }
  | { kind: "credits"; groups: CreditGroup[]; onBack: () => void }
  | { kind: "changelog"; releases: ChangelogRelease[]; onBack: () => void };

export function InfoPage(props: InfoPageProps) {
  const title =
    props.kind === "privacy"
      ? "隐私政策"
      : props.kind === "credits"
        ? "鸣谢"
        : "更新日志";
  return (
    <div className={styles.screen}>
      <section className={styles.frame}>
        <header className={styles.header}>
          <button type="button" onClick={props.onBack}>
            <Icon name="arrow" size={20} />
            返回主菜单
          </button>
          <div>
            <span>小蓝调度员</span>
            <h1>{title}</h1>
          </div>
        </header>

        <div className={styles.contentScroll}>
          <main className={styles.content}>
            {props.kind === "privacy" ? (
              <>
                <p className={styles.updated}>更新日期：{props.updatedAt}</p>
                <p className={styles.intro}>{props.intro}</p>
                <div className={styles.sections}>
                  {props.sections.map((section) => (
                    <section key={section.heading}>
                      <h2>{section.heading}</h2>
                      {section.paragraphs.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
                    </section>
                  ))}
                </div>
              </>
            ) : props.kind === "credits" ? (
              <>
                <p className={styles.intro}>
                  感谢所有参与设计、测试与内容完善的人员。本页内容由
                  <code>src/content/siteContent.ts</code>中的鸣谢数组生成，可直接修改人员、角色和链接。
                </p>
                <div className={styles.creditGroups}>
                  {props.groups.map((group) => (
                    <section key={group.heading}>
                      <h2>{group.heading}</h2>
                      <div className={styles.creditList}>
                        {group.entries.map((entry) => (
                          <article key={`${group.heading}-${entry.name}`}>
                            <div>
                              <strong>{entry.name}</strong>
                              <span>{entry.role}</span>
                            </div>
                            {entry.note ? <p>{entry.note}</p> : null}
                            {entry.href ? (
                              <a href={entry.href} target="_blank" rel="noreferrer">访问链接</a>
                            ) : null}
                          </article>
                        ))}
                      </div>
                    </section>
                  ))}
                </div>
              </>
            ) : (
              <>
                <p className={styles.intro}>查看《小蓝调度员》各版本的功能变化与重要修复。</p>
                <div className={styles.releaseList}>
                  {props.releases.map((release) => (
                    <article key={release.version}>
                      <header>
                        <strong>v{release.version}</strong>
                        <time dateTime={release.date}>{release.date}</time>
                      </header>
                      <h2>{release.title}</h2>
                      <p>{release.summary}</p>
                      <ul>
                        {release.changes.map((change) => <li key={change}>{change}</li>)}
                      </ul>
                    </article>
                  ))}
                </div>
              </>
            )}
          </main>
        </div>

        <footer className={styles.footer}>
          <span>小蓝调度员 v{appVersion} · 黄导</span>
          <button type="button" onClick={props.onBack}>返回</button>
        </footer>
      </section>
    </div>
  );
}
