<?php
/** Server-owned administrator identity. Never trust a role or email supplied by a request. */
function fc_is_admin($user=null) {
    $user=$user??fc_auth_user();
    return is_array($user) && ($user['email']??'')==='e.kuwornu@forgedcoreengineering.com';
}
function fc_admin_defaults() {
    return ['version'=>0,'mode'=>'normal','message'=>'We are carrying out maintenance. Please try again later.','session_version'=>0,'disabled'=>[],'account_versions'=>[],'history'=>[]];
}
function fc_admin_state() {
    $path=dirname(__DIR__).'/auth-private/admin-state.json';
    if(!is_file($path))return fc_admin_defaults();
    $raw=file_get_contents($path);$state=json_decode($raw===false?'':$raw,true);
    if(!is_array($state) || !isset($state['mode'],$state['version']) || !in_array($state['mode'],['normal','read_only','maintenance'],true)) {
        // Do not silently reopen the application if settings cannot be read.
        return array_merge(fc_admin_defaults(),['mode'=>'maintenance','storage_error'=>true]);
    }
    return array_merge(fc_admin_defaults(),$state);
}
function fc_admin_update($input,$actor) {
    if(!fc_is_admin($actor))throw new RuntimeException('Administrator access required.');
    $dir=dirname(__DIR__).'/auth-private';
    $lock=fopen($dir.'/admin-state.lock','c');
    if(!$lock || !flock($lock,LOCK_EX))throw new RuntimeException('Could not lock administration settings.');
    try {
        $state=fc_admin_state();
        if((string)($input['version']??'')!==(string)$state['version'])throw new RuntimeException('Settings changed in another window. Reload before trying again.');
        $action=(string)($input['action']??'');$target='';
        if($action==='mode') {
            $mode=(string)($input['mode']??'');$message=trim((string)($input['message']??''));
            if(!in_array($mode,['normal','read_only','maintenance'],true))throw new InvalidArgumentException('Choose a valid operating mode.');
            if(strlen($message)>500)throw new InvalidArgumentException('Keep the maintenance message within 500 characters.');
            $target=$state['mode'].' → '.$mode;
            $state['mode']=$mode;$state['message']=$message!==''?$message:fc_admin_defaults()['message'];
        } elseif(in_array($action,['suspend','restore'],true)) {
            $target=strtolower(trim((string)($input['email']??'')));$config=fc_auth_config();
            if(!isset($config['users'][$target]) || fc_is_admin(['email'=>$target]))throw new InvalidArgumentException('Choose an existing non-administrator account.');
            $state['disabled'][$target]=$action==='suspend';
            // Restoring an account never revives a session from before suspension.
            $state['account_versions'][$target]=(int)($state['account_versions'][$target]??0)+1;
        } elseif($action==='sign_out') {
            $state['session_version']++;$target='All other accounts';
        } else throw new InvalidArgumentException('Unknown administration action.');
        $state['version']++;unset($state['storage_error']);
        array_unshift($state['history'],['at'=>gmdate('Y-m-d H:i:s').' UTC','actor'=>$actor['email'],'action'=>$action,'target'=>$target]);
        $state['history']=array_slice($state['history'],0,200);
        $json=json_encode($state,JSON_PRETTY_PRINT|JSON_UNESCAPED_UNICODE|JSON_THROW_ON_ERROR);
        $temp=tempnam($dir,'admin-');
        if($temp===false)throw new RuntimeException('Could not prepare administration settings.');
        try {
            if(file_put_contents($temp,$json,LOCK_EX)!==strlen($json))throw new RuntimeException('Could not save administration settings.');
            chmod($temp,0600);
            if(!rename($temp,$dir.'/admin-state.json'))throw new RuntimeException('Could not replace administration settings.');
        } finally {if(is_file($temp))unlink($temp);}
        return $state;
    } finally {flock($lock,LOCK_UN);fclose($lock);}
}
function fc_admin_deny($status,$title,$message) {
    if(fc_auth_json_request() || !in_array($_SERVER['REQUEST_METHOD']??'GET',['GET','HEAD'],true))fc_auth_failure($status,$message);
    http_response_code($status);
    if($status===503)header('Retry-After: 300');
    $h=function($v){return htmlspecialchars((string)$v,ENT_QUOTES,'UTF-8');};
    ?><!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title><?=$h($title)?> · ForgedCore</title><link rel="stylesheet" href="assets/auth.css?v=2"></head><body><main style="max-width:620px;margin:12vh auto;padding:24px"><p class="form-kicker">ForgedCore Engineering</p><h1><?=$h($title)?></h1><p class="muted" style="margin:24px 0;white-space:pre-wrap"><?=$h($message)?></p><p><a href="index.php">Try again</a></p><form action="logout.php" method="post" style="margin-top:24px"><input type="hidden" name="csrf" value="<?=$h(fc_auth_csrf())?>"><button class="submit">Sign out</button></form></main></body></html><?php exit;
}
function fc_admin_enforce($user) {
    if(fc_is_admin($user))return;
    $page=basename($_SERVER['SCRIPT_NAME']??'');
    if(in_array($page,['admin.php','accounting-setup.php','setup-database.php','install.php','enable-gd-helper.php'],true))fc_admin_deny(403,'Administrator access required','Only the designated administrator can access this section.');
    $state=fc_admin_state();
    if($state['mode']==='maintenance')fc_admin_deny(503,'Maintenance in progress',$state['message']);
    if($state['mode']!=='read_only')return;
    $method=$_SERVER['REQUEST_METHOD']??'GET';
    $safePost=in_array($page,['search-clients.php','search-outstanding.php'],true);
    $editPage=in_array($page,['new-receipt.php','new-payslip.php','edit-receipt.php','edit-payslip.php'],true)
        || ($page==='accounting.php' && (isset($_GET['new']) || isset($_GET['edit'])));
    if($editPage || (!in_array($method,['GET','HEAD'],true) && !$safePost))fc_admin_deny(403,'Read-only mode','The administrator has paused changes. You can view and download existing records, but cannot create, change, or delete them.');
}
