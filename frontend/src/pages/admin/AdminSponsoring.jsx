import { useEffect, useState } from 'react';
import { useLang } from '../../context/LanguageContext.jsx';
import { adminFetchSponsoring, adminCreateSponsoring, adminDeleteSponsoring } from '../../api/client.js';

const today = () => new Date().toISOString().slice(0, 10);

export default function AdminSponsoring() {
  const { t } = useLang();
  const [data, setData] = useState({ expenses: [], total: 0 });
  const [form, setForm] = useState({ label: '', amount: '', spent_on: today() });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const reload = () => adminFetchSponsoring().then(setData).catch(() => setError(t('error_generic')));
  useEffect(() => { reload(); }, []);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      await adminCreateSponsoring(form);
      setForm({ label: '', amount: '', spent_on: form.spent_on });
      await reload();
    } catch (err) {
      setError(err?.response?.data?.error || t('error_generic'));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (row) => {
    if (!confirm(t('sponsoring_confirm_delete'))) return;
    await adminDeleteSponsoring(row.id);
    reload();
  };

  const inputCls = 'w-full px-4 py-2.5 rounded-xl border border-rose-200 bg-white focus:outline-none focus:ring-2 focus:ring-rose-300';

  return (
    <div className="space-y-6 fade-in">
      <div className="flex items-end justify-between flex-wrap gap-4">
        <div>
          <h1 className="font-display text-4xl text-ink">{t('admin_sponsoring')}</h1>
          <p className="text-sm text-ink/60 mt-1">{t('sponsoring_intro')}</p>
        </div>
        <div className="rounded-2xl bg-rose-50 px-5 py-3 shadow-soft">
          <div className="text-xs uppercase tracking-wider text-ink/50">{t('sponsoring_total')}</div>
          <div className="font-display text-2xl text-ink">
            {Number(data.total).toLocaleString()} {t('currency')}
          </div>
        </div>
      </div>

      <form onSubmit={submit} className="bg-white rounded-2xl shadow-soft p-6 grid sm:grid-cols-4 gap-4 items-end">
        <div className="sm:col-span-2">
          <label className="block text-xs text-ink/60 mb-1">{t('sponsoring_label')}</label>
          <input className={inputCls} value={form.label} placeholder={t('sponsoring_label_placeholder')}
            onChange={(e) => setForm({ ...form, label: e.target.value })} />
        </div>
        <div>
          <label className="block text-xs text-ink/60 mb-1">{t('sponsoring_amount')} *</label>
          <input required type="number" step="0.01" min="0.01" className={inputCls} value={form.amount}
            onChange={(e) => setForm({ ...form, amount: e.target.value })} />
        </div>
        <div>
          <label className="block text-xs text-ink/60 mb-1">{t('sponsoring_date')}</label>
          <input type="date" className={inputCls} value={form.spent_on}
            onChange={(e) => setForm({ ...form, spent_on: e.target.value })} />
        </div>
        {error && <div className="sm:col-span-4 bg-rose-50 text-rose-700 p-3 rounded-xl text-sm">{error}</div>}
        <div className="sm:col-span-4 flex justify-end">
          <button type="submit" disabled={saving}
            className="px-8 py-2.5 bg-burgundy text-cream rounded-full text-sm uppercase tracking-wider disabled:opacity-50">
            {saving ? '...' : `+ ${t('sponsoring_add')}`}
          </button>
        </div>
      </form>

      <div className="bg-white rounded-2xl shadow-soft overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-sand/50 text-ink/60 uppercase text-xs">
            <tr>
              <th className="text-start p-4">{t('sponsoring_date')}</th>
              <th className="text-start p-4">{t('sponsoring_label')}</th>
              <th className="text-end p-4">{t('sponsoring_amount')}</th>
              <th className="text-end p-4"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-rose-50">
            {data.expenses.map((row) => (
              <tr key={row.id} className="hover:bg-cream/50">
                <td className="p-4 text-ink/70 whitespace-nowrap">{row.spent_on}</td>
                <td className="p-4 text-ink">{row.label || '—'}</td>
                <td className="p-4 text-end font-semibold text-ink whitespace-nowrap">
                  {Number(row.amount).toLocaleString()} {t('currency')}
                </td>
                <td className="p-4 text-end">
                  <button onClick={() => handleDelete(row)} className="text-rose-600 hover:underline">
                    {t('products_delete')}
                  </button>
                </td>
              </tr>
            ))}
            {data.expenses.length === 0 && (
              <tr><td colSpan="4" className="p-8 text-center text-ink/40">{t('sponsoring_empty')}</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
