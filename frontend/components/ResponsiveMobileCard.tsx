"use client";

import React from "react";

export interface MobileCardBadge {
  label: string;
  variant?: "green" | "emerald" | "amber" | "yellow" | "red" | "blue" | "indigo" | "purple" | "gray";
}

export interface MobileCardRow {
  label: string;
  value: React.ReactNode;
  highlight?: boolean;
  className?: string;
}

export interface MobileCardAction {
  label?: string;
  icon?: React.ReactNode;
  onClick: () => void;
  variant?: "primary" | "secondary" | "warning" | "danger";
  title?: string;
}

interface ResponsiveMobileCardProps {
  avatar?: React.ReactNode;
  title: React.ReactNode;
  onTitleClick?: () => void;
  subtitle?: React.ReactNode;
  badge?: MobileCardBadge | React.ReactNode;
  rows?: MobileCardRow[];
  onView?: () => void;
  onDelete?: () => void;
  extraActions?: (MobileCardAction | React.ReactNode)[];
  viewTitle?: string;
  deleteTitle?: string;
  className?: string;
}

export default function ResponsiveMobileCard({
  avatar,
  title,
  onTitleClick,
  subtitle,
  badge,
  rows = [],
  onView,
  onDelete,
  extraActions = [],
  viewTitle = "View Details",
  deleteTitle = "Delete",
  className = "",
}: ResponsiveMobileCardProps) {
  const renderBadge = () => {
    if (!badge) return null;
    if (React.isValidElement(badge) || typeof badge === "string" || typeof badge === "number") {
      return <div className="shrink-0">{badge}</div>;
    }
    const b = badge as MobileCardBadge;
    if (!b.label) return null;

    const variant = (b.variant || "gray").toLowerCase();
    let badgeClass = "bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700";
    if (variant.includes("green") || variant.includes("emerald")) {
      badgeClass = "bg-emerald-50 text-emerald-700 border-emerald-200/80 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30";
    } else if (variant.includes("amber") || variant.includes("yellow")) {
      badgeClass = "bg-amber-50 text-amber-700 border-amber-200/80 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30";
    } else if (variant.includes("red")) {
      badgeClass = "bg-rose-50 text-rose-700 border-rose-200/80 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30";
    } else if (variant.includes("blue") || variant.includes("indigo") || variant.includes("purple")) {
      badgeClass = "bg-blue-50 text-blue-700 border-blue-200/80 dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-500/30";
    }

    return (
      <div className="shrink-0">
        <span
          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold border capitalize ${badgeClass}`}
        >
          {b.label}
        </span>
      </div>
    );
  };

  return (
    <div
      className={`bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs hover:shadow-sm transition-all p-3.5 sm:p-4 space-y-2.5 ${className}`}
    >
      {/* Tier 1: Header Row */}
      <div className="flex items-start justify-between gap-2.5">
        <div className="flex items-start gap-2.5 min-w-0 flex-1">
          {avatar && (
            <div className="w-10 h-10 rounded-xl overflow-hidden shrink-0 mt-0.5 flex items-center justify-center bg-slate-900 dark:bg-blue-600 text-white border border-slate-800 dark:border-blue-500">
              {avatar}
            </div>
          )}
          <div className="min-w-0 flex-1">
            {onTitleClick ? (
              <button
                type="button"
                onClick={onTitleClick}
                className="block w-full text-left font-bold text-slate-900 dark:text-slate-100 hover:text-blue-600 dark:hover:text-blue-400 text-sm truncate leading-tight cursor-pointer"
              >
                {title}
              </button>
            ) : (
              <h4 className="font-bold text-slate-900 dark:text-slate-100 text-sm truncate leading-tight">{title}</h4>
            )}
            {subtitle && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono mt-0.5 truncate">{subtitle}</p>
            )}
          </div>
        </div>
        {renderBadge()}
      </div>

      {/* Tier 2: Key-Value Data Rows */}
      {rows.length > 0 && (
        <div className="py-2 my-1 border-y border-dashed border-slate-200 dark:border-slate-800 space-y-1.5 text-xs">
          {rows.map((row, idx) => (
            <div key={idx} className="flex items-start justify-between gap-3">
              <span className="text-slate-500 dark:text-slate-400 shrink-0">{row.label}</span>
              <span
                className={`text-right break-words ${
                  row.className ||
                  (row.highlight
                    ? "font-bold text-blue-700 dark:text-blue-400"
                    : "font-semibold text-slate-900 dark:text-slate-100")
                }`}
              >
                {row.value}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Tier 3: Actions Footer */}
      <div className="flex items-center justify-end gap-1.5 pt-0.5 flex-wrap">
        {extraActions.map((act, idx) => {
          if (!act) return null;
          if (React.isValidElement(act)) {
            return <React.Fragment key={idx}>{act}</React.Fragment>;
          }
          const action = act as MobileCardAction;
          const btnClass =
            action.variant === "primary"
              ? "bg-blue-50 hover:bg-blue-100 text-blue-700 border-blue-200 dark:bg-blue-500/15 dark:hover:bg-blue-500/25 dark:text-blue-300 dark:border-blue-500/30"
              : action.variant === "warning"
              ? "bg-amber-50 hover:bg-amber-100 text-amber-700 border-amber-200 dark:bg-amber-500/15 dark:hover:bg-amber-500/25 dark:text-amber-300 dark:border-amber-500/30"
              : action.variant === "danger"
              ? "bg-rose-50 hover:bg-rose-100 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:hover:bg-rose-500/25 dark:text-rose-300 dark:border-rose-500/30"
              : "bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200 dark:border-slate-700";
          return (
            <button
              key={idx}
              type="button"
              onClick={action.onClick}
              title={action.title || action.label}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${btnClass}`}
            >
              {action.icon && <span className="shrink-0">{action.icon}</span>}
              {action.label && <span>{action.label}</span>}
            </button>
          );
        })}

        {onView && (
          <button
            type="button"
            onClick={onView}
            title={viewTitle}
            className="p-1.5 text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-500/20 bg-blue-50/60 dark:bg-blue-500/10 rounded-lg transition-colors border border-blue-200/70 dark:border-blue-500/30 cursor-pointer"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"
              />
            </svg>
          </button>
        )}

        {onDelete && (
          <button
            type="button"
            onClick={onDelete}
            title={deleteTitle}
            className="p-1.5 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/20 bg-rose-50/60 dark:bg-rose-500/10 rounded-lg transition-colors border border-rose-200/80 dark:border-rose-500/30 cursor-pointer"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
              />
            </svg>
          </button>
        )}
      </div>
    </div>
  );
}
