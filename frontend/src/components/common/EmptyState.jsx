export default function EmptyState({ title, description }) {
  return <div className="state-card"><strong>{title}</strong>{description && <p>{description}</p>}</div>;
}
