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
  Info,
  ExternalLink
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
  rateName: string;
  energyPrice: number; // €/kWh (average or fixed)
  powerPrice: number;  // €/kW/year
  websiteUrl: string;
  fixedFee?: number;   // €/month
}

const COMPANIES: CompanyRate[] = [
  { name: 'Octopus Energy', rateName: 'Octopus Relax', energyPrice: 0.105, powerPrice: 32.0, websiteUrl: 'https://www.octopusenergy.es' },
  { name: 'Iberdrola', rateName: 'Plan Online', energyPrice: 0.125, powerPrice: 38.0, websiteUrl: 'https://www.iberdrola.es' },
  { name: 'Endesa', rateName: 'Tarifa One', energyPrice: 0.132, powerPrice: 35.5, websiteUrl: 'https://www.endesa.com' },
  { name: 'Naturgy', rateName: 'Tarifa Por Uso', energyPrice: 0.138, powerPrice: 36.0, websiteUrl: 'https://www.naturgy.es' },
  { name: 'Repsol', rateName: 'Tarifa Ahorro', energyPrice: 0.129, powerPrice: 37.0, websiteUrl: 'https://www.repsolluzygas.com' },
  { name: 'Holaluz', rateName: 'Tarifa Justa', energyPrice: 0.155, powerPrice: 34.0, websiteUrl: 'https://www.holaluz.com' },
  { name: 'Plenitude', rateName: 'Tarifa Fácil', energyPrice: 0.122, powerPrice: 36.5, websiteUrl: 'https://www.eniplenitude.es' },
  { name: 'PVPC (Regulado)', rateName: 'Precio Voluntario', energyPrice: 0.145, powerPrice: 30.0, websiteUrl: 'https://www.esios.ree.es/es/pvpc' },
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
  const [step, setStep] = useState<'upload' | 'results'>('upload');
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
        model: "gemini-3.1-pro-preview",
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

      const text = response.text;
      if (!text) {
        throw new Error('No se recibió respuesta de la IA');
      }

      // Limpiar posibles bloques de código markdown
      const cleanJson = text.replace(/```json\n?|```/g, '').trim();
      const result = JSON.parse(cleanJson) as BillData;
      setBillData(result);
      setStep('results');
    } catch (err: any) {
      console.error('Error analizando factura:', err);
      let message = 'No se pudo analizar la factura. Asegúrate de que el archivo es legible y contiene datos de facturación eléctrica.';
      
      if (err.message?.includes('API_KEY_INVALID') || err.message?.includes('API key not valid')) {
        message = 'La clave de API de Gemini no es válida. Por favor, revísala en los ajustes de Vercel.';
      } else if (err.message?.includes('quota') || err.message?.includes('429')) {
        message = 'Se ha superado el límite de uso gratuito de la API. Por favor, inténtalo de nuevo en unos minutos.';
      } else if (err.message?.includes('safety')) {
        message = 'El contenido de la factura fue bloqueado por los filtros de seguridad de la IA.';
      } else if (err.message) {
        console.log('Error detallado:', err.message);
      }
      
      setError(message);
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
      const taxes = subtotal * (IMPUESTO_ELECTRICO + IVA + (IMPUESTO_ELECTRICO * IVA)); // Simplificación de impuestos en cascada
      const totalWithTaxes = subtotal + taxes;

      return {
        name: company.name,
        rateName: company.rateName,
        websiteUrl: company.websiteUrl,
        total: totalWithTaxes,
        energyCost: energyCost * (1 + IMPUESTO_ELECTRICO) * (1 + IVA),
        powerCost: powerCost * (1 + IMPUESTO_ELECTRICO) * (1 + IVA),
        avgKwhPrice: totalWithTaxes / billData.consumo_total_kwh,
        calculation: {
          energy: `${billData.consumo_total_kwh} kWh × ${company.energyPrice.toFixed(4)}€`,
          power: `${billData.potencia_contratada_kw} kW × ${company.powerPrice.toFixed(2)}€/año × (${billData.periodo_facturacion_dias}/365 días)`,
          taxes: `+${(taxes).toFixed(2)}€ (IVA + Imp. Eléctrico)`
        }
      };
    });

    return results.sort((a, b) => a.total - b.total);
  }, [billData]);

  const cheapest = comparisonResults[0];
  const userSavings = billData ? billData.coste_actual_total - (cheapest?.total || 0) : 0;

  const reset = () => {
    setFile(null);
    setPreviewUrl(null);
    setBillData(null);
    setError(null);
    setStep('upload');
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 font-sans selection:bg-brand-100 selection:text-brand-700">
      {/* Sticky Header */}
      <header className="sticky top-0 z-50 bg-white/70 backdrop-blur-md border-b border-slate-100">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 bg-brand-600 rounded-xl flex items-center justify-center shadow-lg shadow-brand-200">
              <Zap className="w-5 h-5 text-white fill-white" />
            </div>
            <span className="text-lg font-bold tracking-tight text-slate-800">Comparador <span className="text-brand-600">de Luz</span></span>
          </div>
          <div className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-500">
            <div className="flex items-center gap-1.5 px-3 py-1 bg-brand-50 text-brand-700 rounded-full text-[10px] font-bold uppercase tracking-wider">
              <Euro className="w-3.5 h-3.5" />
              Impuestos Incluidos
            </div>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-6 py-12">
        <AnimatePresence mode="wait">
          {step === 'upload' ? (
            <motion.div
              key="upload-view"
              initial={{ opacity: 0, x: -20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 20 }}
              className="space-y-16"
            >
              {/* Hero Section */}
              <div className="text-center">
                <motion.h1 
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="text-4xl md:text-6xl font-extrabold text-slate-900 tracking-tight mb-6 leading-[1.1]"
                >
                  Deja de pagar de más <br />
                  <span className="text-transparent bg-clip-text bg-gradient-to-r from-brand-600 to-brand-400">en tu factura de luz</span>
                </motion.h1>
                <motion.p 
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.1 }}
                  className="text-lg text-slate-500 max-w-2xl mx-auto leading-relaxed"
                >
                  Sube tu factura en PDF o imagen. Nuestra IA analizará tus consumos reales y encontrará la tarifa que más te hace ahorrar.
                </motion.p>
              </div>

              <div className="max-w-2xl mx-auto">
                <section className="bg-white rounded-[2.5rem] shadow-sm border border-slate-100 p-8">
                  <h2 className="text-lg font-bold mb-6 flex items-center gap-2 text-slate-800">
                    <Upload className="w-5 h-5 text-brand-600" />
                    Subir Factura
                  </h2>
                  
                  <div 
                    onDragOver={onDragOver}
                    onDrop={onDrop}
                    onClick={() => fileInputRef.current?.click()}
                    className={`
                      relative border-2 border-dashed rounded-[2rem] p-10 text-center cursor-pointer transition-all duration-300
                      ${file ? 'border-brand-200 bg-brand-50/50 shadow-inner' : 'border-slate-200 hover:border-brand-400 hover:bg-slate-50/50'}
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
                      <div className="space-y-4">
                        <div className="w-14 h-14 bg-brand-100 rounded-2xl flex items-center justify-center mx-auto shadow-sm">
                          <CheckCircle2 className="w-7 h-7 text-brand-600" />
                        </div>
                        <div>
                          <p className="font-bold text-slate-900 truncate max-w-[180px] mx-auto">{file.name}</p>
                          <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{(file.size / 1024 / 1024).toFixed(2)} MB</p>
                        </div>
                        <button 
                          onClick={(e) => {
                            e.stopPropagation();
                            setFile(null);
                            setPreviewUrl(null);
                            setBillData(null);
                          }}
                          className="text-xs font-bold text-red-500 hover:text-red-600 transition-colors uppercase tracking-wider"
                        >
                          Cambiar archivo
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-4">
                        <div className="w-14 h-14 bg-slate-50 rounded-2xl flex items-center justify-center mx-auto group-hover:scale-110 transition-transform">
                          <Upload className="w-7 h-7 text-slate-300" />
                        </div>
                        <div>
                          <p className="font-bold text-slate-800">Arrastra tu factura</p>
                          <p className="text-xs text-slate-400 font-medium">PDF, JPG o PNG</p>
                        </div>
                      </div>
                    )}
                  </div>

                  {file && (
                    <button
                      onClick={analyzeBill}
                      disabled={isAnalyzing}
                      className="w-full mt-8 py-4 bg-slate-900 text-white rounded-2xl font-bold shadow-xl shadow-slate-200 hover:bg-slate-800 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 transition-all active:scale-[0.98]"
                    >
                      {isAnalyzing ? (
                        <>
                          <Loader2 className="w-5 h-5 animate-spin" />
                          Analizando...
                        </>
                      ) : (
                        <>
                          <Zap className="w-5 h-5 fill-white" />
                          Analizar Factura
                        </>
                      )}
                    </button>
                  )}

                  {error && (
                    <motion.div 
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="mt-6 p-4 bg-red-50 border border-red-100 rounded-2xl flex items-start gap-3 text-red-600 text-sm"
                    >
                      <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
                      <p className="font-medium leading-relaxed">{error}</p>
                    </motion.div>
                  )}
                </section>
              </div>
            </motion.div>
          ) : (
            <motion.div
              key="results-view"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              className="space-y-12"
            >
              {/* Back Button */}
              <div className="flex items-center justify-between">
                <button 
                  onClick={reset}
                  className="flex items-center gap-2 text-slate-500 hover:text-brand-600 font-bold text-sm transition-colors group"
                >
                  <div className="w-8 h-8 rounded-full bg-white border border-slate-100 flex items-center justify-center group-hover:bg-brand-50 group-hover:border-brand-100 transition-all">
                    <TrendingDown className="w-4 h-4 rotate-90" />
                  </div>
                  Volver a subir factura
                </button>
                <div className="flex items-center gap-2 px-4 py-2 bg-brand-50 text-brand-700 rounded-2xl text-xs font-bold uppercase tracking-wider">
                  <CheckCircle2 className="w-4 h-4" />
                  Análisis Completado
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-12">
                {/* Left Column: Current Bill Summary */}
                <div className="lg:col-span-4">
                  <div className="bg-white rounded-[2.5rem] shadow-sm border border-slate-100 p-8 sticky top-24">
                    <div className="flex items-center justify-between mb-6">
                      <h2 className="text-lg font-bold text-slate-800">Tu factura actual</h2>
                      <span className="px-3 py-1 bg-slate-100 text-slate-500 text-[10px] font-bold uppercase tracking-wider rounded-full">
                        {billData?.tarifa}
                      </span>
                    </div>

                    <div className="text-center mb-8">
                      <div className="text-5xl font-black text-slate-900 mb-1">
                        {billData?.coste_actual_total.toFixed(2)}<span className="text-2xl font-bold text-slate-400 ml-1">€</span>
                      </div>
                      <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">Importe Total</p>
                    </div>

                    <div className="space-y-4 pt-6 border-t border-slate-50">
                      <div className="grid grid-cols-2 gap-4">
                        <div className="bg-slate-50 rounded-2xl p-4">
                          <p className="data-label">Potencia</p>
                          <p className="data-value">{billData?.potencia_contratada_kw} kW</p>
                        </div>
                        <div className="bg-slate-50 rounded-2xl p-4">
                          <p className="data-label">Periodo</p>
                          <p className="data-value">{billData?.periodo_facturacion_dias} días</p>
                        </div>
                      </div>

                      <div className="space-y-3">
                        <p className="data-label">Consumo ({billData?.consumo_total_kwh} kWh)</p>
                        <div className="space-y-2">
                          {[
                            { label: 'Punta', kwh: billData?.consumo_punta_kwh, cost: billData?.coste_punta_actual, color: 'bg-brand-500' },
                            { label: 'Llano', kwh: billData?.consumo_llano_kwh, cost: billData?.coste_llano_actual, color: 'bg-brand-300' },
                            { label: 'Valle', kwh: billData?.consumo_valle_kwh, cost: billData?.coste_valle_actual, color: 'bg-brand-100' }
                          ].map((item) => (
                            <div key={item.label} className="flex items-center justify-between text-xs group">
                              <div className="flex items-center gap-2">
                                <div className={`w-1.5 h-1.5 rounded-full ${item.color}`} />
                                <span className="text-slate-500 font-medium">{item.label}</span>
                                <span className="text-slate-300 font-mono">{item.kwh} kWh</span>
                              </div>
                              <span className="font-mono font-bold text-slate-700">
                                {item.cost?.toFixed(2)}€
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Right Column: Comparison */}
                <div className="lg:col-span-8 space-y-8">
                  {/* Savings Card */}
                  <div className="bg-emerald-600 rounded-[2.5rem] shadow-xl shadow-emerald-100 p-8 text-white relative overflow-hidden">
                    <div className="relative z-10">
                      <p className="text-emerald-100 text-[10px] font-bold uppercase tracking-widest mb-6">Ahorro Estimado</p>
                      <div className="text-center mb-8">
                        <div className="text-6xl font-black mb-2">
                          {userSavings > 0 ? userSavings.toFixed(2) : '0.00'}<span className="text-2xl font-bold opacity-60 ml-1">€</span>
                        </div>
                        <p className="text-emerald-50 text-sm font-medium">al mes con {cheapest?.name}</p>
                      </div>
                      
                      <div className="bg-white/10 backdrop-blur-md rounded-2xl p-4 flex items-center gap-4">
                        <div className="w-10 h-10 bg-white/20 rounded-xl flex items-center justify-center">
                          <TrendingDown className="w-6 h-6" />
                        </div>
                        <p className="text-sm font-bold leading-tight">
                          {userSavings > 0 
                            ? `Podrías ahorrar un ${((userSavings / (billData?.coste_actual_total || 1)) * 100).toFixed(1)}% en tu factura`
                            : 'Ya tienes una de las mejores tarifas del mercado'}
                        </p>
                      </div>
                    </div>
                    <div className="absolute -right-4 -bottom-4 w-32 h-32 bg-white/10 rounded-full blur-3xl" />
                  </div>

                  {/* Chart Section */}
                  <section className="bg-white rounded-[2.5rem] shadow-sm border border-slate-100 p-8">
                    <div className="flex items-center justify-between mb-8">
                      <h3 className="text-lg font-bold text-slate-800 flex items-center gap-2">
                        <BarChart3 className="w-5 h-5 text-brand-600" />
                        Comparativa de Mercado
                      </h3>
                    </div>
                    <div className="h-[350px] w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          layout="vertical"
                          data={comparisonResults}
                          margin={{ top: 5, right: 80, left: 20, bottom: 5 }}
                        >
                          <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#f1f5f9" />
                          <XAxis type="number" hide />
                          <YAxis 
                            dataKey="name" 
                            type="category" 
                            width={120} 
                            axisLine={false} 
                            tickLine={false}
                            tick={{ fill: '#64748b', fontSize: 12, fontWeight: 600 }}
                          />
                          <Tooltip 
                            cursor={{ fill: '#f8fafc' }}
                            content={({ active, payload }) => {
                              if (active && payload && payload.length) {
                                return (
                                  <div className="bg-white p-4 shadow-2xl border border-slate-100 rounded-2xl">
                                    <p className="text-sm font-bold text-slate-800 mb-1">{payload[0].payload.name}</p>
                                    <p className="text-lg font-mono font-black text-brand-600">{Number(payload[0].value).toFixed(2)}€</p>
                                  </div>
                                );
                              }
                              return null;
                            }}
                          />
                          <Bar dataKey="total" radius={[0, 12, 12, 0]} barSize={24}>
                            {comparisonResults.map((entry, index) => (
                              <Cell key={`cell-${index}`} fill={index === 0 ? '#10b981' : entry.total > (billData?.coste_actual_total || 0) ? '#f1f5f9' : '#0ea5e9'} />
                            ))}
                            <LabelList 
                              dataKey="total" 
                              position="right" 
                              formatter={(v: number) => `${v.toFixed(2)}€`}
                              style={{ fill: '#64748b', fontSize: 12, fontWeight: 700, fontFamily: 'JetBrains Mono' }}
                            />
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </section>

                  {/* Table Section */}
                  <section className="bg-white rounded-[2.5rem] shadow-sm border border-slate-100 overflow-hidden">
                    <div className="p-8 border-b border-slate-50">
                      <h3 className="text-lg font-bold text-slate-800 flex items-center gap-2">
                        <Building2 className="w-5 h-5 text-brand-600" />
                        Detalle por Compañía
                      </h3>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="bg-slate-50/50">
                            <th className="px-8 py-4 text-[10px] font-bold text-slate-400 uppercase tracking-widest">Compañía y Tarifa</th>
                            <th className="px-8 py-4 text-[10px] font-bold text-slate-400 uppercase tracking-widest">Desglose del Cálculo</th>
                            <th className="px-8 py-4 text-[10px] font-bold text-slate-400 uppercase tracking-widest text-right">Total Estimado</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-50">
                          {comparisonResults.map((res, idx) => (
                            <tr key={res.name} className={`group hover:bg-slate-50/50 transition-colors ${idx === 0 ? 'bg-emerald-50/30' : ''}`}>
                              <td className="px-8 py-6">
                                <div className="flex items-center gap-3">
                                  <div className={`w-8 h-8 rounded-lg flex items-center justify-center ${idx === 0 ? 'bg-emerald-500 text-white' : 'bg-slate-100 text-slate-400'}`}>
                                    <Building2 className="w-4 h-4" />
                                  </div>
                                  <div>
                                    <span className="font-bold text-slate-700 block leading-tight">{res.name}</span>
                                    <span className="text-[10px] font-medium text-slate-400 block">{res.rateName}</span>
                                    {idx === 0 && (
                                      <span className="text-[9px] font-black text-emerald-600 uppercase tracking-tighter">
                                        Mejor Opción
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </td>
                              <td className="px-8 py-6">
                                <div className="space-y-1">
                                  <div className="flex items-center gap-2 text-[10px] text-slate-500">
                                    <Zap className="w-3 h-3 text-brand-400" />
                                    <span className="font-mono">{res.calculation.energy}</span>
                                  </div>
                                  <div className="flex items-center gap-2 text-[10px] text-slate-500">
                                    <BarChart3 className="w-3 h-3 text-brand-400" />
                                    <span className="font-mono">{res.calculation.power}</span>
                                  </div>
                                  <div className="flex items-center gap-2 text-[10px] text-emerald-600 font-bold">
                                    <Info className="w-3 h-3" />
                                    <span className="font-mono">{res.calculation.taxes}</span>
                                  </div>
                                </div>
                              </td>
                              <td className="px-8 py-6 text-right">
                                <div className="flex flex-col items-end gap-2">
                                  <span className={`font-mono font-bold ${idx === 0 ? 'text-emerald-600 text-lg' : 'text-slate-900'}`}>
                                    {res.total.toFixed(2)}€
                                  </span>
                                  <a 
                                    href={res.websiteUrl} 
                                    target="_blank" 
                                    rel="noopener noreferrer"
                                    className={`
                                      flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[10px] font-bold transition-all
                                      ${idx === 0 
                                        ? 'bg-emerald-500 text-white hover:bg-emerald-600 shadow-md shadow-emerald-100' 
                                        : 'bg-slate-100 text-slate-500 hover:bg-slate-200'}
                                    `}
                                  >
                                    Ir a la web
                                    <ExternalLink className="w-3 h-3" />
                                  </a>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </section>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
        
        {/* Footer Disclaimer */}
        <footer className="mt-24 pb-20">
          <div className="bg-slate-100/50 rounded-[2.5rem] p-10 border border-slate-200/50">
            <div className="flex flex-col md:flex-row gap-8 items-start">
              <div className="w-12 h-12 bg-white rounded-2xl flex items-center justify-center shadow-sm shrink-0">
                <Info className="w-6 h-6 text-slate-400" />
              </div>
              <div className="space-y-4">
                <h4 className="text-xs font-black text-slate-400 uppercase tracking-widest text-left">Información Legal y Metodología</h4>
                <p className="text-sm text-slate-500 leading-relaxed max-w-4xl text-left">
                  Los cálculos mostrados son estimaciones basadas en tarifas medias de mercado y datos extraídos mediante Inteligencia Artificial. 
                  El coste real puede variar según impuestos locales, peajes específicos y variaciones diarias del mercado eléctrico. 
                  Esta herramienta tiene fines informativos; consulta siempre con la comercializadora antes de realizar un cambio de contrato.
                </p>
                <div className="flex flex-wrap gap-4 pt-2">
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest px-3 py-1 bg-white rounded-full border border-slate-200/50">IVA 21% Incluido</span>
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest px-3 py-1 bg-white rounded-full border border-slate-200/50">Impuesto Eléctrico Incluido</span>
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest px-3 py-1 bg-white rounded-full border border-slate-200/50">Actualizado 2026</span>
                </div>
              </div>
            </div>
          </div>
          
          <div className="mt-12 text-center">
            <p className="text-[10px] font-black text-slate-300 uppercase tracking-[0.2em]">
              Powered by Gemini 3.1 Pro & Electricity Data Spain
            </p>
          </div>
        </footer>
      </main>
    </div>
  );
}
