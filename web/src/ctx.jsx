import React, { createContext, useContext, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
export const Me = createContext(null);
export const useMe = () => useContext(Me);
export const can = (me, ...caps) => caps.some((c) => me?.caps.includes(c));
/** داخل جلسة دعم: الإجراء ظاهر فقط إن كان مفتاحه ضمن صلاحيات موظف الدعم (والخادم يفحصه أيضًا) */
export const allow = (me, ...keys) => !me?.support || keys.some((k) => me.support.perms.includes(k));
/** مفاتيح التصدير المطلوبة لرابط (مطابقة لحارس الخادم) */
export const exportKeys = (u) => (/\/assets\/import\/template/.test(u) ? ['assets.import'] : /\/export\/assets\.xlsx/.test(u) ? ['assets.export', 'reports.excel'] : /\/balances\/export\.xlsx/.test(u) ? ['balances.import', 'reports.excel'] : /\.pdf(\?|$)|\/print(\?|$)|format=pdf/.test(u) ? ['reports.pdf'] : ['reports.excel']);
/** عنوان الصفحة في الشريط العلوي */
export function Title({ children, sub }) {
  const [el, setEl] = useState(null);
  useEffect(() => setEl(document.getElementById('page-title')), []);
  return el ? createPortal(<div><h1>{children}</h1>{sub && <div className="sub">{sub}</div>}</div>, el) : null;
}
