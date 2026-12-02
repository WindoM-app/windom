import { GuidePanel } from '../onboarding/GuidePanel';

/** The guide button in the top corner; the widgets themselves are on the grid. */
export function TopBar(): React.ReactElement {
  return (
    <div className="top-bar">
      <GuidePanel />
    </div>
  );
}
