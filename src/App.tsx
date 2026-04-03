/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useMemo } from 'react';
import { GoogleGenAI, Type } from "@google/genai";
import { 
  Upload, 
  FileText, 
  Zap, 
  Euro, 
  TrendingDown, 
  AlertCircle, 
  CheckCircle2, 
  Loader2,
  BarChart3,
  Building2,
  Info
} from 'lucide-react';
import { 
  BarChart, 
  Bar, 
  XAxis, 
  YAxis, 
  CartesianGrid, 
  Tooltip, 
  ResponsiveContainer, 
  Cell,
  LabelList
} from 'recharts';
import { motion, AnimatePresence } from 'motion/react';

// --- Constants & Types ---

interface BillData {
  consumo_punta_kwh: number;
  consumo_llano_kwh: number;
  consumo_valle_kwh: number;
  consumo_total_kwh: number;
  potencia_contratada_kw: number;
  periodo_facturacion_dias: number;
  tarifa: string;
  coste_actual_total: number;
  precio_kwh_actual: number;
  precio_punta_actual: number;
  precio_llano_actual: number;
  precio_valle_actual: number;
  coste_punta_actual: number;
  coste_llano_actual: number;
  coste_valle_actual: number;
  termino_potencia_actual: number;
  termino_energia_actual: number;
  alquiler_equipos_actual: number;
  otros_cargos_actual: number;
}

interface CompanyRate {
  name: string;
  energyPrice: number; // €/kWh (average or fixed)
  powerPrice: number;  // €/kW/year
  fixedFee?: number;   // €/month
}

const COMPANIES: CompanyRate[] = [
  { name: 'Octopus Energy', energyPrice: 0.105, powerPrice: 32.0 },
  { name: 'Iberdrola', energyPrice: 0.125, powerPrice: 38.0 },
  { name: 'Endesa', energyPrice: 0.132, powerPrice: 35.5 },
  { name: 'Naturgy', energyPrice: 0.138, powerPrice: 36.0 },
  { name: 'Repsol', energyPrice: 0.129, powerPrice: 37.0 },
  { name: 'Holaluz', energyPrice: 0.155, powerPrice: 34.0 },
  { name: 'Plenitude', energyPrice: 0.122, powerPrice: 36.5 },
  { name: 'PVPC (Regulado)', energyPrice: 0.145, powerPrice: 30.0 }, // Estimación media
];

const IVA = 0.21; // IVA actual en España (21% desde 2024 para la mayoría de casos)
const IMPUESTO_ELECTRICO = 0.0511269635; // ~5.11%

// --- Components ---

export default function App() {
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [billData, setBillData] = useState<BillData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFile = e.target.files?.[0];
    if (selectedFile) {
      processFile(selectedFile);
    }
  };

  const processFile = (selectedFile: File) => {
    if (!['application/pdf', 'image/jpeg', 'image/png'].includes(selectedFile.type)) {
      setError('Por favor, sube un archivo PDF o una imagen (JPG/PNG).');
      return;
    }
    setFile(selectedFile);
    setError(null);
    setBillData(null);
    
    const url = URL.createObjectURL(selectedFile);
    setPreviewUrl(url);
  };

  const onDragOver = (e: React.DragEvent) => {
    e.preventDefault();
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const droppedFile = e.dataTransfer.files[0];
    if (droppedFile) {
      processFile(droppedFile);
    }
  };

  const analyzeBill = async () => {
    if (!file) return;

    setIsAnalyzing(true);
    setError(null);

    try {
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) {
        setError('La clave de API de Gemini no está configurada. Por favor, añádela en los ajustes de Vercel.');
        setIsAnalyzing(false);
        return;
      }
      const ai = new GoogleGenAI({ apiKey });
      const reader = new FileReader();
      
      const base64Promise = new Promise<string>((resolve) => {
        reader.onload = () => {
          const base64 = (reader.result as string).split(',')[1];
          resolve(base64);
        };
        reader.readAsDataURL(file);
      });

      const base64Data = await base64Promise;

      const response = await ai.models.generateContent({
        model: "gemini-3-flash-preview", // Using a supported model
        contents: [
          {
            parts: [
              {
                inlineData: {
                  mimeType: file.type,
                  data: base64Data
                }
              },
              {
                text: `Analiza esta factura de luz española. Extrae los siguientes datos en formato JSON estricto:
                - consumo_punta_kwh (número)
                - consumo_llano_kwh (número)
                - consumo_valle_kwh (número)
                - consumo_total_kwh (número)
                - potencia_contratada_kw (número)
                - periodo_facturacion_dias (número)
                - tarifa (string, ej: 2.0TD)
                - coste_actual_total (número, el total FINAL de la factura con todos los impuestos incluidos)
                - precio_kwh_actual (número, el precio FINAL medio por kWh que está pagando el usuario)
                - precio_punta_actual (número, precio por kWh en periodo punta con impuestos)
                - precio_llano_actual (número, precio por kWh en periodo llano con impuestos)
                - precio_valle_actual (número, precio por kWh en periodo valle con impuestos)
                - coste_punta_actual (número, coste total del consumo en periodo punta con impuestos)
                - coste_llano_actual (número, coste total del consumo en periodo llano con impuestos)
                - coste_valle_actual (número, coste total del consumo en periodo valle con impuestos)
                - termino_potencia_actual (número, el coste total FINAL del término de potencia con impuestos)
                - termino_energia_actual (número, el coste total FINAL del término de energía con impuestos)
                - alquiler_equipos_actual (número, el coste del alquiler del contador con impuestos)
                - otros_cargos_actual (número, otros cargos como servicios de mantenimiento, financiación bono social, etc., con impuestos)
                
                IMPORTANTE: La suma de (termino_potencia_actual + termino_energia_actual + alquiler_equipos_actual + otros_cargos_actual) debe aproximarse lo máximo posible al coste_actual_total.
                
                Si no hay desglose por periodos, pon el total en consumo_punta_kwh y 0 en los demás.
                Asegúrate de que los números sean decimales si es necesario.`
              }
            ]
          }
        ],
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              consumo_punta_kwh: { type: Type.NUMBER },
              consumo_llano_kwh: { type: Type.NUMBER },
              consumo_valle_kwh: { type: Type.NUMBER },
              consumo_total_kwh: { type: Type.NUMBER },
              potencia_contratada_kw: { type: Type.NUMBER },
              periodo_facturacion_dias: { type: Type.NUMBER },
              tarifa: { type: Type.STRING },
              coste_actual_total: { type: Type.NUMBER },
              precio_kwh_actual: { type: Type.NUMBER },
              precio_punta_actual: { type: Type.NUMBER },
              precio_llano_actual: { type: Type.NUMBER },
              precio_valle_actual: { type: Type.NUMBER },
              coste_punta_actual: { type: Type.NUMBER },
              coste_llano_actual: { type: Type.NUMBER },
              coste_valle_actual: { type: Type.NUMBER },
              termino_potencia_actual: { type: Type.NUMBER },
              termino_energia_actual: { type: Type.NUMBER },
              alquiler_equipos_actual: { type: Type.NUMBER },
              otros_cargos_actual: { type: Type.NUMBER },
            },
            required: [
              "consumo_punta_kwh", 
              "consumo_llano_kwh", 
              "consumo_valle_kwh", 
              "consumo_total_kwh", 
              "potencia_contratada_kw", 
              "periodo_facturacion_dias", 
              "tarifa", 
              "coste_actual_total",
              "precio_kwh_actual",
              "precio_punta_actual",
              "precio_llano_actual",
              "precio_valle_actual",
              "coste_punta_actual",
              "coste_llano_actual",
              "coste_valle_actual",
              "termino_potencia_actual",
              "termino_energia_actual",
              "alquiler_equipos_actual",
              "otros_cargos_actual"
            ]
          }
        }
      });

      const result = JSON.parse(response.text || '{}') as BillData;
      setBillData(result);
    } catch (err) {
      console.error(err);
      setError('No se pudo analizar la factura. Asegúrate de que el archivo es legible y contiene datos de facturación eléctrica.');
    } finally {
      setIsAnalyzing(false);
    }
  };

  const comparisonResults = useMemo(() => {
    if (!billData) return [];

    const results = COMPANIES.map(company => {
      const energyCost = billData.consumo_total_kwh * company.energyPrice;
      const powerCost = (billData.potencia_contratada_kw * company.powerPrice * billData.periodo_facturacion_dias) / 365;
      
      const subtotal = energyCost + powerCost;
      const totalWithTaxes = subtotal * (1 + IMPUESTO_ELECTRICO) * (1 + IVA);

      return {
        name: company.name,
        total: totalWithTaxes,
        energyCost: energyCost * (1 + IMPUESTO_ELECTRICO) * (1 + IVA),
        powerCost: powerCost * (1 + IMPUESTO_ELECTRICO) * (1 + IVA),
        avgKwhPrice: totalWithTaxes / billData.consumo_total_kwh
      };
    });

    return results.sort((a, b) => a.total - b.total);
  }, [billData]);

  const cheapest = comparisonResults[0];
  const userSavings = billData ? billData.coste_actual_total - (cheapest?.total || 0) : 0;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 font-sans p-4 md:p-8">
      <div className="max-w-5xl mx-auto">
        {/* Header */}
        <header className="mb-12 text-center">
          <div className="inline-flex items-center justify-center p-3 bg-blue-600 rounded-2xl mb-4 shadow-lg shadow-blue-200">
            <Zap className="w-8 h-8 text-white fill-white" />
          </div>
          <h1 className="text-4xl font-bold tracking-tight text-slate-900 mb-2">
            Comparador de Facturas de Luz
          </h1>
          <p className="text-slate-500 text-lg max-w-2xl mx-auto">
            Sube tu factura y nuestra IA analizará tu consumo para encontrar la compañía más barata para ti.
          </p>
          <div className="mt-4 flex justify-center">
            <span className="px-3 py-1 bg-slate-200 text-slate-600 text-[10px] font-bold rounded-full uppercase tracking-wider">
              IVA (21%) e Impuesto Eléctrico incluidos en todos los cálculos
            </span>
          </div>
        </header>

        <main className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          {/* Left Column: Upload & Preview */}
          <div className="lg:col-span-5 space-y-6">
            <section className="bg-white rounded-3xl shadow-sm border border-slate-200 p-6">
              <h2 className="text-xl font-semibold mb-4 flex items-center gap-2">
                <Upload className="w-5 h-5 text-blue-600" />
                Subir Factura
              </h2>
              
              <div 
                onDragOver={onDragOver}
                onDrop={onDrop}
                onClick={() => fileInputRef.current?.click()}
                className={`
                  border-2 border-dashed rounded-2xl p-8 text-center cursor-pointer transition-all
                  ${file ? 'border-blue-200 bg-blue-50' : 'border-slate-200 hover:border-blue-400 hover:bg-slate-50'}
                `}
              >
                <input 
                  type="file" 
                  ref={fileInputRef} 
                  onChange={handleFileChange} 
                  className="hidden" 
                  accept=".pdf,.jpg,.jpeg,.png"
                />
                
                {file ? (
                  <div className="space-y-3">
                    <div className="w-12 h-12 bg-blue-100 rounded-full flex items-center justify-center mx-auto">
                      <CheckCircle2 className="w-6 h-6 text-blue-600" />
                    </div>
                    <div>
                      <p className="font-medium text-slate-900 truncate max-w-[200px] mx-auto">{file.name}</p>
                      <p className="text-xs text-slate-500">{(file.size / 1024 / 1024).toFixed(2)} MB</p>
                    </div>
                    <button 
                      onClick={(e) => {
                        e.stopPropagation();
                        setFile(null);
                        setPreviewUrl(null);
                        setBillData(null);
                      }}
                      className="text-xs text-red-500 hover:underline"
                    >
                      Cambiar archivo
                    </button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="w-12 h-12 bg-slate-100 rounded-full flex items-center justify-center mx-auto">
                      <Upload className="w-6 h-6 text-slate-400" />
                    </div>
                    <div>
                      <p className="font-medium text-slate-900">Haz clic o arrastra tu factura</p>
                      <p className="text-sm text-slate-500">PDF, JPG o PNG</p>
                    </div>
                  </div>
                )}
              </div>

              {file && !billData && (
                <button
                  onClick={analyzeBill}
                  disabled={isAnalyzing}
                  className="w-full mt-6 py-4 bg-blue-600 text-white rounded-xl font-semibold shadow-lg shadow-blue-200 hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 transition-all"
                >
                  {isAnalyzing ? (
                    <>
                      <Loader2 className="w-5 h-5 animate-spin" />
                      Analizando factura...
                    </>
                  ) : (
                    <>
                      <Zap className="w-5 h-5" />
                      Analizar con IA
                    </>
                  )}
                </button>
              )}

              {error && (
                <div className="mt-4 p-4 bg-red-50 border border-red-100 rounded-xl flex items-start gap-3 text-red-700 text-sm">
                  <AlertCircle className="w-5 h-5 shrink-0" />
                  <p>{error}</p>
                </div>
              )}
            </section>
          </div>

          {/* Right Column: Results */}
          <div className="lg:col-span-7 space-y-8">
            <AnimatePresence mode="wait">
              {!billData ? (
                <motion.div 
                  key="empty"
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -20 }}
                  className="bg-white rounded-3xl shadow-sm border border-slate-200 p-12 text-center flex flex-col items-center justify-center min-h-[400px]"
                >
                  <div className="w-20 h-20 bg-slate-50 rounded-full flex items-center justify-center mb-6">
                    <BarChart3 className="w-10 h-10 text-slate-300" />
                  </div>
                  <h3 className="text-xl font-semibold text-slate-900 mb-2">Esperando datos...</h3>
                  <p className="text-slate-500 max-w-xs">
                    Sube y analiza tu factura para ver la comparativa de precios detallada.
                  </p>
                </motion.div>
              ) : (
                <motion.div 
                  key="results"
                  initial={{ opacity: 0, scale: 0.95 }}
                  animate={{ opacity: 1, scale: 1 }}
                  className="space-y-8"
                >
                  {/* Summary Cards */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="bg-white rounded-3xl shadow-sm border border-slate-200 p-6">
                      <p className="text-sm text-slate-500 mb-1">Tu factura actual</p>
                      <div className="flex items-baseline gap-2">
                        <span className="text-3xl font-bold text-slate-900">{billData.coste_actual_total.toFixed(2)}€</span>
                        <span className="text-sm text-slate-400">Total</span>
                      </div>
                      <div className="mt-4 space-y-4 pt-4 border-t border-slate-50">
                        {/* Basic Info */}
                        <div className="grid grid-cols-2 gap-4">
                          <div>
                            <p className="text-[10px] uppercase tracking-wider text-slate-400 font-bold">Potencia Contratada</p>
                            <p className="text-sm font-semibold">{billData.potencia_contratada_kw} kW</p>
                          </div>
                          <div>
                            <p className="text-[10px] uppercase tracking-wider text-slate-400 font-bold">Periodo</p>
                            <p className="text-sm font-semibold">{billData.periodo_facturacion_dias} días</p>
                          </div>
                        </div>

                        {/* Consumption Breakdown */}
                        <div className="space-y-2">
                          <p className="text-[10px] uppercase tracking-wider text-slate-400 font-bold">Desglose de Consumo ({billData.consumo_total_kwh} kWh)</p>
                          <div className="bg-slate-50 rounded-xl p-3 space-y-2">
                            <div className="flex justify-between text-xs">
                              <span className="text-slate-500">Punta ({billData.consumo_punta_kwh} kWh)</span>
                              <span className="font-medium">{billData.precio_punta_actual.toFixed(4)}€/kWh → {billData.coste_punta_actual.toFixed(2)}€</span>
                            </div>
                            <div className="flex justify-between text-xs">
                              <span className="text-slate-500">Llano ({billData.consumo_llano_kwh} kWh)</span>
                              <span className="font-medium">{billData.precio_llano_actual.toFixed(4)}€/kWh → {billData.coste_llano_actual.toFixed(2)}€</span>
                            </div>
                            <div className="flex justify-between text-xs">
                              <span className="text-slate-500">Valle ({billData.consumo_valle_kwh} kWh)</span>
                              <span className="font-medium">{billData.precio_valle_actual.toFixed(4)}€/kWh → {billData.coste_valle_actual.toFixed(2)}€</span>
                            </div>
                          </div>
                        </div>

                        {/* Other Costs */}
                        <div className="grid grid-cols-2 gap-y-3 gap-x-4">
                          <div>
                            <p className="text-[10px] uppercase tracking-wider text-slate-400 font-bold">T. Potencia</p>
                            <p className="text-sm font-semibold">{billData.termino_potencia_actual.toFixed(2)} €</p>
                          </div>
                          <div>
                            <p className="text-[10px] uppercase tracking-wider text-slate-400 font-bold">T. Energía</p>
                            <p className="text-sm font-semibold">{billData.termino_energia_actual.toFixed(2)} €</p>
                          </div>
                          <div>
                            <p className="text-[10px] uppercase tracking-wider text-slate-400 font-bold">Alquiler Equipos</p>
                            <p className="text-sm font-semibold">{billData.alquiler_equipos_actual.toFixed(2)} €</p>
                          </div>
                          <div>
                            <p className="text-[10px] uppercase tracking-wider text-slate-400 font-bold">Otros Cargos</p>
                            <p className="text-sm font-semibold">{billData.otros_cargos_actual.toFixed(2)} €</p>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="bg-green-600 rounded-3xl shadow-lg shadow-green-100 p-6 text-white">
                      <p className="text-green-100 text-sm mb-1">Ahorro estimado</p>
                      <div className="flex items-baseline gap-2">
                        <span className="text-3xl font-bold">{userSavings > 0 ? userSavings.toFixed(2) : '0.00'}€</span>
                        <span className="text-green-100 text-sm">al mes</span>
                      </div>
                      <div className="mt-4 flex items-center gap-2 bg-white/20 rounded-xl p-3">
                        <TrendingDown className="w-5 h-5" />
                        <p className="text-sm font-medium">
                          {userSavings > 0 
                            ? `Podrías ahorrar un ${((userSavings / billData.coste_actual_total) * 100).toFixed(1)}%`
                            : 'Ya tienes una tarifa muy competitiva'}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Chart */}
                  <section className="bg-white rounded-3xl shadow-sm border border-slate-200 p-6">
                    <h3 className="text-lg font-semibold mb-6 flex items-center gap-2">
                      <BarChart3 className="w-5 h-5 text-blue-600" />
                      Comparativa Visual
                    </h3>
                    <div className="h-[300px] w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          layout="vertical"
                          data={comparisonResults}
                          margin={{ top: 5, right: 30, left: 40, bottom: 5 }}
                        >
                          <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#f1f5f9" />
                          <XAxis type="number" hide />
                          <YAxis 
                            dataKey="name" 
                            type="category" 
                            width={100} 
                            axisLine={false} 
                            tickLine={false}
                            tick={{ fill: '#64748b', fontSize: 12 }}
                          />
                          <Tooltip 
                            cursor={{ fill: '#f8fafc' }}
                            contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1)' }}
                            formatter={(value: number) => [`${value.toFixed(2)}€`, 'Total Estimado']}
                          />
                          <Bar dataKey="total" radius={[0, 8, 8, 0]} barSize={20}>
                            {comparisonResults.map((entry, index) => (
                              <Cell key={`cell-${index}`} fill={index === 0 ? '#16a34a' : '#3b82f6'} />
                            ))}
                            <LabelList 
                              dataKey="total" 
                              position="right" 
                              formatter={(v: number) => `${v.toFixed(2)}€`}
                              style={{ fill: '#64748b', fontSize: 11, fontWeight: 600 }}
                            />
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </section>

                  {/* Table */}
                  <section className="bg-white rounded-3xl shadow-sm border border-slate-200 overflow-hidden">
                    <div className="p-6 border-b border-slate-100">
                      <h3 className="text-lg font-semibold flex items-center gap-2">
                        <Building2 className="w-5 h-5 text-blue-600" />
                        Detalle por Compañía
                      </h3>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="bg-slate-50">
                            <th className="px-6 py-4 text-xs font-bold text-slate-400 uppercase tracking-wider">Compañía</th>
                            <th className="px-6 py-4 text-xs font-bold text-slate-400 uppercase tracking-wider">Energía (con IVA)</th>
                            <th className="px-6 py-4 text-xs font-bold text-slate-400 uppercase tracking-wider">Potencia (con IVA)</th>
                            <th className="px-6 py-4 text-xs font-bold text-slate-400 uppercase tracking-wider text-right">Total (con IVA)</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {comparisonResults.map((res, idx) => (
                            <tr key={res.name} className={`hover:bg-slate-50 transition-colors ${idx === 0 ? 'bg-green-50/30' : ''}`}>
                              <td className="px-6 py-4">
                                <div className="flex items-center gap-2">
                                  <span className="font-semibold text-slate-900">{res.name}</span>
                                  {idx === 0 && (
                                    <span className="px-2 py-0.5 bg-green-100 text-green-700 text-[10px] font-bold rounded-full">
                                      MÁS BARATA
                                    </span>
                                  )}
                                </div>
                                <p className="text-[11px] text-slate-400">{res.avgKwhPrice.toFixed(3)} €/kWh (con IVA)</p>
                              </td>
                              <td className="px-6 py-4 text-sm text-slate-600">{res.energyCost.toFixed(2)}€</td>
                              <td className="px-6 py-4 text-sm text-slate-600">{res.powerCost.toFixed(2)}€</td>
                              <td className="px-6 py-4 text-right">
                                <span className={`font-bold ${idx === 0 ? 'text-green-600 text-lg' : 'text-slate-900'}`}>
                                  {res.total.toFixed(2)}€
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </section>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </main>

        {/* Footer Disclaimer */}
        <footer className="mt-16 pt-8 border-t border-slate-200 text-center pb-12">
          <div className="flex items-center justify-center gap-2 text-slate-400 mb-4">
            <Info className="w-4 h-4" />
            <p className="text-xs max-w-2xl">
              Disclaimer: Los precios mostrados son estimaciones basadas en tarifas medias de mercado y datos extraídos por IA. 
              El coste real puede variar según impuestos locales, peajes específicos y variaciones diarias del mercado eléctrico. 
              Consulta siempre con la comercializadora antes de realizar un cambio.
            </p>
          </div>
          <p className="text-slate-300 text-[10px] uppercase tracking-widest font-bold">
            Powered by Gemini AI & Electricity Data Spain 2026
          </p>
        </footer>
      </div>
    </div>
  );
}
