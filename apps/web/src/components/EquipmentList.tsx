import { activity, equipmentLevel } from '../status';
import { useLive } from '../live';
import { useView, view } from '../view';
import { Icon } from './Icon';
import { Tag } from './Tag';

// Grouped by the job each machine does in the cell.
const GROUPS: [string, string[]][] = [
  ['Handling', ['CV-101', 'R-201', 'R-202']],
  ['Forming', ['PR-301', 'HPU-301']],
  ['Cooling', ['P-401', 'CT-401', 'T-401']],
];

export function EquipmentList({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const registry = useLive((state) => state.registry);
  const frame = useLive((state) => state.readings);
  const selected = useView((state) => state.selected);
  return (
    <aside className="equipment" aria-label="Equipment" data-open={open}>
      <div className="panel-head">
        {open && <h2>Equipment</h2>}
        <button type="button" className="button-bare" onClick={onToggle} aria-expanded={open}
          aria-label={open ? 'Collapse the equipment list' : 'Expand the equipment list'}>
          <Icon name="side" />
        </button>
      </div>
      {registry && frame && GROUPS.map(([group, ids]) => (
        <section key={group}>
          {open && <h3>{group}</h3>}
          <ul>
            {ids.map((id) => (
              <li key={id}>
                <button
                  type="button" aria-pressed={selected === id}
                  onClick={() => view.select(selected === id ? null : id)}
                >
                  <Tag id={id} level={equipmentLevel(frame, id)} />
                  {open && (
                    <span className="equipment-text">
                      <span>{registry.equipment.find((one) => one.id === id)?.name}</span>
                      <small>{activity(frame, id, registry)}</small>
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </aside>
  );
}
