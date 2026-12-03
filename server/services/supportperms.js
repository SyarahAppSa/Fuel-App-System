// كتالوج صلاحيات موظفي الدعم داخل حسابات العملاء: كل إجراء مفتاح مستقل، مع قوالب جاهزة.
// يستخدمه الخادم (الحارس) والواجهة (جدول الصلاحيات).

export const CATALOG = [
  { key: 'assets', label: 'المعدات والمركبات', actions: [['view', 'عرض'], ['create', 'إضافة'], ['edit', 'تعديل'], ['deactivate', 'إيقاف'], ['import', 'استيراد Excel'], ['export', 'تصدير Excel']] },
  { key: 'tanks', label: 'الخزانات والمخزون', actions: [['view', 'عرض'], ['create', 'إضافة'], ['edit', 'تعديل'], ['move', 'تسجيل حركة'], ['approve_adjust', 'اعتماد تسوية']] },
  { key: 'balances', label: 'أرصدة المعدات والمحافظ', actions: [['view', 'عرض الرصيد'], ['add', 'إضافة رصيد'], ['edit', 'تعديل أو تصفير'], ['transfer', 'تحويل بين الفروع'], ['import', 'رفع تعديلات Excel'], ['approve', 'اعتماد الحركة']] },
  { key: 'orders', label: 'الطلبات والرحلات', actions: [['view', 'عرض'], ['create', 'إنشاء'], ['edit', 'تعديل'], ['change_carrier', 'تغيير الناقل'], ['cancel', 'إلغاء'], ['review_pod', 'مراجعة إثبات التسليم']] },
  { key: 'qrnfc', label: 'QR وNFC', actions: [['view', 'عرض'], ['issue', 'إصدار وطباعة'], ['bind', 'ربط بمعدة أو خزان'], ['suspend', 'إيقاف'], ['replace', 'استبدال']] },
  { key: 'reports', label: 'التقارير', actions: [['view', 'عرض التقرير'], ['excel', 'تنزيل Excel'], ['pdf', 'تنزيل PDF']] },
  { key: 'finance', label: 'العقود والمالية', actions: [['view', 'عرض'], ['contract_edit', 'إنشاء أو تعديل عقد'], ['invoices_review', 'مراجعة الفواتير'], ['settle', 'تسجيل أو اعتماد التسوية']] },
  { key: 'users', label: 'مستخدمو العميل', actions: [['view', 'عرض'], ['add', 'إضافة مستخدم'], ['edit_perms', 'تعديل صلاحياته'], ['suspend', 'إيقاف حسابه']] },
];
export const ALL_KEYS = CATALOG.flatMap((s) => s.actions.map(([a]) => `${s.key}.${a}`));
export const LABEL = Object.fromEntries(CATALOG.flatMap((s) => s.actions.map(([a, l]) => [`${s.key}.${a}`, `${s.label}: ${l}`])));

const views = CATALOG.map((s) => `${s.key}.view`);
export const TEMPLATES = {
  view_only: { label: 'مشاهدة فقط', perms: views },
  ops_support: { label: 'دعم تشغيلي', perms: [...views, 'assets.create', 'assets.edit', 'assets.import', 'tanks.move', 'orders.create', 'orders.edit', 'orders.change_carrier', 'orders.review_pod',
    'qrnfc.issue', 'qrnfc.bind', 'qrnfc.suspend', 'qrnfc.replace', 'reports.excel', 'reports.pdf'] },
  full: { label: 'وصول كامل', perms: ALL_KEYS },
};

export function clean(perms) {
  const p = [...new Set((perms || []).filter((k) => ALL_KEYS.includes(k)))];
  // أي إجراء في قسم يقتضي صلاحية عرضه
  for (const k of [...p]) { const v = k.split('.')[0] + '.view'; if (!p.includes(v)) p.push(v); }
  return p.sort((a, b) => ALL_KEYS.indexOf(a) - ALL_KEYS.indexOf(b));
}

/** صلاحيات العميل المقابلة (لتمرير فحوص المسارات وإظهار الأقسام)؛ الحارس يفحص كل إجراء بمفتاحه */
const CAPS = {
  'assets.view': ['asset.view', 'fueling.view'], 'assets.create': ['asset.manage'], 'assets.edit': ['asset.manage'], 'assets.deactivate': ['asset.manage'], 'assets.import': ['asset.manage'],
  'tanks.view': ['inventory.view', 'fueling.view'], 'tanks.create': ['inventory.manage', 'org.manage'], 'tanks.edit': ['inventory.manage'], 'tanks.move': ['inventory.manage', 'fueling.create'], 'tanks.approve_adjust': ['exception.decide'],
  'balances.view': ['asset.view', 'wallet.manage'], 'balances.add': ['asset.manage', 'wallet.manage'], 'balances.edit': ['asset.manage', 'wallet.manage'], 'balances.transfer': ['wallet.manage', 'asset.manage'], 'balances.import': ['asset.manage'], 'balances.approve': ['asset.manage', 'wallet.manage'],
  'orders.view': ['order.view', 'doc.view'], 'orders.create': ['order.create'], 'orders.edit': ['order.create'], 'orders.change_carrier': ['order.create'], 'orders.cancel': ['order.create'], 'orders.review_pod': ['receipt.confirm', 'order.create'],
  'qrnfc.view': ['nfc.manage', 'asset.view'], 'qrnfc.issue': ['nfc.manage', 'asset.manage'], 'qrnfc.bind': ['nfc.manage'], 'qrnfc.suspend': ['nfc.manage', 'asset.manage'], 'qrnfc.replace': ['nfc.manage', 'asset.manage'],
  'reports.view': ['report.view'], 'finance.view': ['finance.view', 'price.view'], 'finance.contract_edit': ['order.create'], 'finance.invoices_review': ['finance.view'], 'finance.settle': ['wallet.manage'],
  'users.view': ['team.manage'], 'users.add': ['team.manage'], 'users.edit_perms': ['team.manage'], 'users.suspend': ['team.manage'],
};
export const capsFor = (perms) => new Set(perms.flatMap((k) => CAPS[k] || []));
