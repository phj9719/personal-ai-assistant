import assert from "node:assert/strict";
import test from "node:test";
import {defaultCategories} from "../src/features/finance/ledger/model.ts";
import {exportLedger,parseLedgerImport} from "../src/features/finance/ledger/import.ts";
import {tableRows} from "../src/features/shared/import.ts";
import type {Account} from "../src/features/finance/model.ts";

const raw={"거래 이름":"가상 결제","거래 유형":"지출","거래일":"2026-01-01","금액(원)":"6000",
  "결제·입금 방식":"카드","결제수단·입금 계좌":"가상 카드","대분류":" 카페 ・ 간식 ","세부 분류":"가상 세부","상세 내용 및 메모":"가상 메모",
  "카드 결제 구분":"할부","할부 개월 수":"6","할부 이자 유형":"부분무이자"};
const first:Account={id:"card1",institution:"가상 카드",name:"테스트용",kind:"card"};
const second:Account={...first,id:"card2",name:"다른 별칭"};
const categories=defaultCategories.map(row=>row.name==="카페·간식" ? {...row,children:[{id:"child",name:"가상 세부",active:true}]} : row);

test("CSV 카드명, 별칭, 이름 정규화와 할부 조건을 보존한다",()=>{
  const result=parseLedgerImport(raw,[first],categories,[]);
  assert.equal(result.row?.ledger?.accountId,first.id);
  assert.equal(result.row?.ledger?.subcategoryId,"child");
  assert.equal(result.row?.detail,"가상 메모");
  assert.equal(result.row?.ledger?.installment?.months,6);
  assert.equal(result.row?.ledger?.installment?.interestType,"partial");
  for (const method of ["카드결제","card"," ＣＡＲＤ "]) {
    assert.ok(parseLedgerImport({...raw,"결제·입금 방식":method},[first],categories,[]).row);
  }
  const [csv]=tableRows(exportLedger([result.row!],categories,[first]));
  assert.equal(parseLedgerImport(csv,[first,second],categories,[]).row?.ledger?.accountId,first.id);
  assert.ok(parseLedgerImport(csv,[first,second],categories,[result.row!]).error);
  const dbRecord={...result.row!,ledger:{...result.row!.ledger!,installment:{firstDue:null,estimatedInterest:null,interestType:"partial" as const,months:6}}};
  assert.ok(parseLedgerImport(raw,[first],categories,[dbRecord]).error);
});

test("애매한 결제수단과 없는 분류는 사용자 매핑으로만 해결한다",()=>{
  assert.match(parseLedgerImport(raw,[first,second],categories,[]).error ?? "",/여러 개/);
  const undefinedCategory={...raw,"대분류":"없는 대분류"};
  const category=categories.find(row=>row.name==="카페·간식")!;
  assert.match(parseLedgerImport(undefinedCategory,[first,second],categories,[],{account:second.id}).error ?? "",/없는 대분류/);
  const result=parseLedgerImport(undefinedCategory,[first,second],categories,[],{account:second.id,category:category.id,subcategory:"child"});
  assert.equal(result.row?.ledger?.accountId,second.id);
  assert.equal(result.row?.ledger?.categoryId,category.id);
  assert.match(parseLedgerImport(raw,[first],defaultCategories,[]).error ?? "",/가상 세부/);
  assert.ok(parseLedgerImport(raw,[first],categories,[],{account:"other-user"}).error);
});
