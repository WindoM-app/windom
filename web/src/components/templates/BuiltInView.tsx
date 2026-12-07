import { useSettings, useSettingsSection } from '../../contexts/SettingsContext';
import { turnsOff } from '../../lib/community-templates';
import { TEMPLATES } from '../../lib/templates';
import { DetailPane, TemplateCard, WidgetLists, useDetail } from './parts';
import { templatePreview } from './preview-model';
import { useApplyTemplate, type Status } from './status';

export function BuiltInView({ say }: { say: (s: Status) => void }) {
  const { settings } = useSettings();
  const layout = useSettingsSection('layout');
  const apply = useApplyTemplate(say);
  const detail = useDetail();
  const entries = TEMPLATES.map((t) => ({ t, model: templatePreview({ ...t, items: t.layout }, settings) }));
  const open = entries.find((e) => e.t.id === detail.openId);

  const applyButton = (t: (typeof TEMPLATES)[number]) => (
    <button type="button" className="tpl-btn tpl-btn-primary" onClick={() => apply(t)} aria-label={`Apply ${t.name}`}>
      Apply
    </button>
  );

  return (
    <>
      <div className="library-window-results" hidden={!!open}>
        <ul className="tpl-grid" aria-label="Built-in templates">
          {entries.map(({ t, model }) => (
            <TemplateCard
              key={t.id}
              name={t.name}
              model={model}
              sub={t.description}
              inUse={layout.template === t.id}
              onOpen={(from) => detail.open(t.id, from)}
            >
              {applyButton(t)}
            </TemplateCard>
          ))}
        </ul>
      </div>
      {open && (
        <DetailPane name={open.t.name} model={open.model} onBack={detail.close} actions={applyButton(open.t)}>
          <p className="tpl-desc">{open.t.description}</p>
          <WidgetLists model={open.model} off={turnsOff(open.t)} />
        </DetailPane>
      )}
    </>
  );
}
