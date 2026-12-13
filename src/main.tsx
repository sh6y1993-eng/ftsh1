import '@fontsource/cairo/400.css';
import '@fontsource/cairo/600.css';
import '@fontsource/cairo/700.css';
import '@fontsource/cairo/800.css';
import '@fontsource/cairo/900.css';
import '@fontsource/tajawal/500.css';
import '@fontsource/tajawal/700.css';
import '@fontsource/tajawal/900.css';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { startDeviceClassTracking } from './utils/deviceClass.ts';
import { applyBigText, isBigTextEnabled } from './utils/bigText.ts';
import { enforceRememberMeOnLaunch } from './utils/rememberMe.ts';

enforceRememberMeOnLaunch();
startDeviceClassTracking();
applyBigText(isBigTextEnabled());

createRoot(document.getElementById('root')!).render(<App />);
