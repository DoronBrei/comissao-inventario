import React from 'react';
import { Building2, ClipboardCheck, Database, FileSpreadsheet, LayoutDashboard, Package, Users } from 'lucide-react';

interface DashboardViewProps {
  totalAssetsCount: number;
  sectorsCount: number;
  servidoresCount: number;
  activeCommissionsCount: number;
  seededDemo: boolean;
  seeding: boolean;
  onSeedDemo: () => void;
  onOpenImportExport: (tab: 'import' | 'export') => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  totalAssetsCount,
  sectorsCount,
  servidoresCount,
  activeCommissionsCount,
  seededDemo,
  seeding,
  onSeedDemo,
  onOpenImportExport,
}) => {
  return (
    <div className="space-y-6">
      {totalAssetsCount === 0 && !seededDemo ? (
        <div className="bg-white border border-[#C3E3CF] rounded-xl p-6 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <h2 className="text-base font-bold text-[#004222]">Bem-vindo ao Inventário SAP</h2>
            <p className="text-xs text-slate-600 mt-1 max-w-2xl leading-relaxed">
              Comece importando sua planilha Excel ou CSV de bens patrimoniais, cadastrando setores e servidores, ou carregue uma base inicial de exemplo para explorar auditorias em tempo real e QR Codes.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => onOpenImportExport('import')}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#004D28] bg-[#E8F5ED] border border-[#C3E3CF] rounded-lg hover:bg-[#D8EFE1] transition-colors cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4" />
              Importar Excel / CSV
            </button>
            <button
              type="button"
              disabled={seeding}
              onClick={onSeedDemo}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#006E3A] rounded-lg hover:bg-[#00572E] disabled:opacity-50 transition-colors cursor-pointer"
            >
              <Database className="w-4 h-4" />
              {seeding ? 'Carregando...' : 'Carregar Base Inicial'}
            </button>
          </div>
        </div>
      ) : null}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4 flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-lg bg-[#E8F5ED] text-[#006E3A] flex items-center justify-center shrink-0">
            <Package className="w-5 h-5" />
          </div>
          <div>
            <p className="text-xs text-slate-500">Total de Bens</p>
            <p className="text-2xl font-bold font-mono-tabular text-[#004222]">{totalAssetsCount}</p>
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4 flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-lg bg-[#E8F5ED] text-[#006E3A] flex items-center justify-center shrink-0">
            <Building2 className="w-5 h-5" />
          </div>
          <div>
            <p className="text-xs text-slate-500">Setores / Locais</p>
            <p className="text-2xl font-bold font-mono-tabular text-[#004222]">{sectorsCount}</p>
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4 flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-lg bg-[#E8F5ED] text-[#006E3A] flex items-center justify-center shrink-0">
            <Users className="w-5 h-5" />
          </div>
          <div>
            <p className="text-xs text-slate-500">Servidores</p>
            <p className="text-2xl font-bold font-mono-tabular text-[#004222]">{servidoresCount}</p>
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4 flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-lg bg-[#E8F5ED] text-[#006E3A] flex items-center justify-center shrink-0">
            <ClipboardCheck className="w-5 h-5" />
          </div>
          <div>
            <p className="text-xs text-slate-500">Comissões Ativas</p>
            <p className="text-2xl font-bold font-mono-tabular text-[#004222]">{activeCommissionsCount}</p>
          </div>
        </div>
      </div>

      <div className="bg-white border border-[#C3E3CF] rounded-xl p-10 text-center">
        <div className="w-12 h-12 rounded-xl bg-[#E8F5ED] text-[#006E3A] flex items-center justify-center mx-auto">
          <LayoutDashboard className="w-6 h-6" />
        </div>
        <h2 className="text-sm font-bold text-[#004222] mt-4">Painel Geral</h2>
        <p className="text-xs text-slate-600 mt-1 max-w-md mx-auto leading-relaxed">
          Totais consolidados diretamente do banco PostgreSQL. Utilize o menu lateral para consultar patrimônio sob demanda, inventariar setores e emitir relatórios completos.
        </p>
      </div>
    </div>
  );
};
