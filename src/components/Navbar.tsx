import React from 'react';
import { ScreenState, PlayerProfile } from '../types/game';
import { Sparkles, Lightbulb, Coins, Tv, Eye, Volume2, VolumeX, User, ArrowRight, LogOut } from 'lucide-react';
import { sounds } from '../utils/audio';

interface NavbarProps {
  currentScreen: ScreenState;
  onNavigate: (screen: ScreenState) => void;
  user: PlayerProfile | null;
  tvMode: boolean;
  onToggleTV: () => void;
  eyeComfortMode?: boolean;
  onToggleEyeComfort?: () => void;
  isMuted: boolean;
  onToggleMute: () => void;
  onLogout?: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  currentScreen,
  onNavigate,
  user,
  tvMode,
  onToggleTV,
  eyeComfortMode = false,
  onToggleEyeComfort,
  isMuted,
  onToggleMute,
  onLogout
}) => {
  const showBack = currentScreen !== 'HOME' && currentScreen !== 'SPLASH';

  const handleBack = () => {
    sounds.playTap();
    if (currentScreen === 'GAME_SOLO' || currentScreen === 'LEVELS') {
      onNavigate('CATEGORIES');
    } else if (currentScreen === 'CATEGORIES' || currentScreen === 'GAME_LOCAL' || currentScreen === 'ONLINE_LOBBY') {
      onNavigate('MODE_SELECT');
    } else if (currentScreen === 'MODE_SELECT' || currentScreen === 'PROFILE' || currentScreen === 'LEADERBOARD' || currentScreen === 'SETTINGS') {
      onNavigate('HOME');
    } else {
      onNavigate('HOME');
    }
  };

  return (
    <header
      className="sticky top-0 z-40 bg-slate-900/90 backdrop-blur-md border-b border-slate-800 px-4 md:px-8 pb-3 transition-colors"
      style={{ paddingTop: 'calc(env(safe-area-inset-top, 0px) + 0.75rem)' }}
    >
      <div className="max-w-6xl mx-auto flex items-center justify-between gap-4">
        {/* Brand Zone */}
        <div className="flex items-center gap-3">
          {showBack && (
            <button
              onClick={handleBack}
              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition-colors"
              title="رجوع"
              aria-label="رجوع"
            >
              <ArrowRight className="w-5 h-5" />
            </button>
          )}
          <button
            onClick={() => {
              sounds.playTap();
              onNavigate('HOME');
            }}
            className="flex items-center gap-2 group text-right"
          >
            <span className="text-2xl font-black tracking-tight text-white group-hover:text-amber-400 transition-colors">
              فتّشها
            </span>
            <span className="hidden sm:inline text-xs font-semibold text-amber-400 bg-amber-400/10 px-2 py-0.5 rounded border border-amber-400/20">
              نتحداك في كل كلمة
            </span>
          </button>
        </div>

        {/* Center Nav Links */}
        <nav className="hidden lg:flex items-center gap-6 text-sm font-medium text-slate-300">
          <button
            onClick={() => {
              sounds.playTap();
              onNavigate('MODE_SELECT');
            }}
            className={`hover:text-amber-400 transition-colors whitespace-nowrap ${currentScreen === 'MODE_SELECT' ? 'text-amber-400 font-bold' : ''}`}
          >
            العب الآن
          </button>
          <button
            onClick={() => {
              sounds.playTap();
              onNavigate('CATEGORIES');
            }}
            className={`hover:text-amber-400 transition-colors whitespace-nowrap ${currentScreen === 'CATEGORIES' ? 'text-amber-400 font-bold' : ''}`}
          >
            المراحل
          </button>
          <button
            onClick={() => {
              sounds.playTap();
              onNavigate('LEADERBOARD');
            }}
            className={`hover:text-amber-400 transition-colors whitespace-nowrap ${currentScreen === 'LEADERBOARD' ? 'text-amber-400 font-bold' : ''}`}
          >
            المتصدرين
          </button>
          <button
            onClick={() => {
              sounds.playTap();
              onNavigate('SETTINGS');
            }}
            className={`hover:text-amber-400 transition-colors whitespace-nowrap ${currentScreen === 'SETTINGS' ? 'text-amber-400 font-bold' : ''}`}
          >
            الإعدادات
          </button>
        </nav>

        {/* User Stats & Controls */}
        <div className="flex items-center gap-2 sm:gap-3">
          {user && (
            <div className="hidden sm:flex items-center gap-3 bg-slate-800/80 px-3 py-1.5 rounded-xl border border-slate-700/60 text-xs">
              <div className="flex items-center gap-1.5 text-amber-300 font-bold" title="العملات الذهبية">
                <Coins className="w-3.5 h-3.5 text-amber-400" />
                <span>{user.coins}</span>
              </div>
              <span className="text-slate-600">|</span>
              <div className="flex items-center gap-1.5 text-cyan-300 font-bold" title="التلميحات المتبقية">
                <Lightbulb className="w-3.5 h-3.5 text-cyan-400" />
                <span>{user.hintsRemaining}</span>
              </div>
            </div>
          )}

          {/* Eye Comfort Mode Quick Toggle */}
          {onToggleEyeComfort && (
            <button
              onClick={() => {
                sounds.playTap();
                onToggleEyeComfort();
              }}
              className={`p-2 rounded-lg border text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer ${
                eyeComfortMode
                  ? 'bg-amber-500/20 text-amber-300 border-amber-500/45'
                  : 'bg-slate-800 text-slate-400 border-slate-700 hover:text-slate-200'
              }`}
              title="وضع الراحة البصرية (Eye Comfort Mode)"
            >
              <Eye className="w-4 h-4" />
              <span className="hidden md:inline">
                {eyeComfortMode ? 'الراحة البصرية: مفعل' : 'الراحة البصرية'}
              </span>
            </button>
          )}

          {/* TV Mode Toggle */}
          <button
            onClick={() => {
              sounds.playTap();
              onToggleTV();
            }}
            className={`p-2 rounded-lg border text-xs font-semibold transition-all flex items-center gap-1.5 ${
              tvMode 
                ? 'bg-sky-500/20 text-sky-300 border-sky-500/40' 
                : 'bg-slate-800 text-slate-400 border-slate-700 hover:text-slate-200'
            }`}
            title="وضع التلفزيون والريموت"
          >
            <Tv className="w-4 h-4" />
            <span className="hidden md:inline">{tvMode ? 'وضع التلفزيون: مفعل' : 'وضع TV'}</span>
          </button>

          {/* Mute Toggle */}
          <button
            onClick={() => {
              sounds.playTap();
              onToggleMute();
            }}
            className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 hover:text-white transition-colors"
            title={isMuted ? 'تشغيل الصوت' : 'كتم الصوت'}
            aria-label={isMuted ? 'تشغيل الصوت' : 'كتم الصوت'}
          >
            {isMuted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4 text-emerald-400" />}
          </button>

          {/* Profile Shortcut & Sign Out */}
          {user ? (
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => {
                  sounds.playTap();
                  onNavigate('PROFILE');
                }}
                className="flex items-center gap-2 p-1 pr-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 transition-colors cursor-pointer"
              >
                <img
                  src={user.avatar}
                  alt={user.displayName}
                  className="w-7 h-7 rounded-full object-cover border border-amber-400"
                />
                <span className="hidden sm:inline text-xs font-bold text-amber-300 truncate max-w-[90px]">
                  {user.displayName}
                </span>
              </button>
              {onLogout && (
                <button
                  onClick={onLogout}
                  className="p-2 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-rose-300 hover:text-rose-200 transition-colors cursor-pointer flex items-center gap-1"
                  title="تسجيل الخروج"
                  aria-label="تسجيل الخروج"
                >
                  <LogOut className="w-4 h-4" />
                  <span className="hidden md:inline text-xs font-bold">خروج</span>
                </button>
              )}
            </div>
          ) : (
            <button
              onClick={() => {
                sounds.playTap();
                onNavigate('AUTH');
              }}
              className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs flex items-center gap-1.5 transition-colors"
            >
              <User className="w-4 h-4" />
              <span>دخول</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
};
