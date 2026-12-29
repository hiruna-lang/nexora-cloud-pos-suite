import * as React from 'react';
import { QuickForm, type QuickField } from '../../components/QuickForm';
import { useProductOptions } from '../../lib/useProductOptions';

const START_ROWS = 3;

/** Creates a school booklist from catalogue items (BKS-02). */
export function BooklistForm(): React.JSX.Element {
  const [open, setOpen] = React.useState(false);
  const [rows, setRows] = React.useState(START_ROWS);
  const { variants } = useProductOptions(open);
  const itemFields: QuickField[] = Array.from({ length: rows }, (_, i) => [
    { name: `item${i}`, label: `Book ${i + 1}`, options: variants, required: i === 0 },
    { name: `qty${i}`, label: `Copies of book ${i + 1}`, initial: '1' },
  ]).flat();
  return (
    <QuickForm
      label="New Booklist"
      path="/bookshop/booklists"
      refreshKeys={['bookshop-booklists']}
      onOpen={() => {
        setOpen(true);
        setRows(START_ROWS);
      }}
      onAddRow={() => setRows((n) => n + 1)}
      fields={[
        { name: 'code', label: 'Code', required: true },
        { name: 'name', label: 'Name', required: true },
        { name: 'school', label: 'School' },
        { name: 'grade', label: 'Grade', required: true },
        { name: 'year', label: 'Academic year', required: true },
        ...itemFields,
      ]}
      toBody={(v) => ({
        code: v['code'],
        name: v['name'],
        schoolName: v['school'] || undefined,
        schoolGrade: v['grade'],
        academicYear: v['year'],
        items: Array.from({ length: rows }, (_, i) => ({
          variantId: v[`item${i}`],
          quantity: Number(v[`qty${i}`]),
        })).filter((item) => item.variantId),
      })}
    />
  );
}
