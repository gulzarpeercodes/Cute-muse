import type { ControlSettings, TouchMode } from '../input/controlSettings';

interface Props {
  settings: ControlSettings;
  onChange: (settings: ControlSettings) => void;
}

const TOUCH_OPTIONS: { value: TouchMode; label: string }[] = [
  { value: 'auto', label: 'Auto' },
  { value: 'on', label: 'On' },
  { value: 'off', label: 'Off' },
];

/** Control settings: touch-control visibility. Mobile steering is the
 *  on-screen ◀ ▶ buttons; PC uses the keyboard. */
export function SettingsPanel({ settings, onChange }: Props) {
  const update = (patch: Partial<ControlSettings>) =>
    onChange({ ...settings, ...patch });

  return (
    <div className="settings-panel">
      <div className="settings-group">
        <p className="settings-label">Steering</p>
        <p className="settings-status">
          On touch screens, hold the ◀ ▶ buttons to steer and GAS / BRAKE
          to drive. On PC, use W A S D or the arrow keys.
        </p>
      </div>

      <div className="settings-group">
        <p className="settings-label">Touch controls</p>
        <div className="settings-options" role="radiogroup" aria-label="Touch controls">
          {TOUCH_OPTIONS.map((option) => (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={settings.touchMode === option.value}
              className={`settings-option${
                settings.touchMode === option.value ? ' settings-option-active' : ''
              }`}
              onClick={() => update({ touchMode: option.value })}
            >
              <span>{option.label}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
