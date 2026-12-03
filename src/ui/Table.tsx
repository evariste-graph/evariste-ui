/**
 * Table primitives — a Linear-density <table> wrapper.
 *
 * Usage:
 *
 *   <Table>
 *     <THead>
 *       <TR>
 *         <TH>Name</TH>
 *         <TH>Status</TH>
 *       </TR>
 *     </THead>
 *     <TBody>
 *       {rows.map((r) => (
 *         <TR key={r.id}>
 *           <TD>{r.name}</TD>
 *           <TD><Pill>{r.status}</Pill></TD>
 *         </TR>
 *       ))}
 *     </TBody>
 *   </Table>
 *
 * The actual styling lives in the ``.ev-table`` component class
 * block in :file:`src/index.css` so we don't have to repeat 6
 * Tailwind utilities on every table row.
 *
 * React / TS note:
 *   - These are thin wrappers around the plain HTML elements for
 *     type safety: callers can't accidentally pass a <div> to <TR>.
 *   - The ``as``-less pattern (one component per tag) is more
 *     ergonomic than a single polymorphic ``<Table.*>`` family.
 */
import type { ReactNode } from 'react';

export function Table({ children, className = '' }: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className="surface overflow-hidden">
      <table className={['ev-table', className].join(' ')}>{children}</table>
    </div>
  );
}

export function THead({ children }: { children: ReactNode }) {
  return <thead>{children}</thead>;
}

export function TBody({ children }: { children: ReactNode }) {
  return <tbody>{children}</tbody>;
}

export function TR({
  children,
  onClick,
  className = '',
}: {
  children: ReactNode;
  onClick?: () => void;
  className?: string;
}) {
  return (
    <tr onClick={onClick} className={[onClick && 'cursor-pointer', className].filter(Boolean).join(' ')}>
      {children}
    </tr>
  );
}

export function TH({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  return <th className={className}>{children}</th>;
}

export function TD({
  children,
  className = '',
  colSpan,
}: {
  children: ReactNode;
  className?: string;
  colSpan?: number;
}) {
  return (
    <td className={className} colSpan={colSpan}>
      {children}
    </td>
  );
}
